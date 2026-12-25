import {
  EFFORTS,
  type AgentId,
  type EmptyTier,
  offeredTiersFor,
  sameModel,
  type Effort,
  type ModelRef,
  type ProjectMode,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import {
  decideSessionByRules,
  workFactsOf,
  workProfile,
  type RiskSignal,
  type RuleCandidate,
  type Work,
} from "@livespec/decider";
import type { DecisionContext } from "@livespec/decider-system-one/server";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { decisionIdOf } from "./decision-id.ts";
import { offerFor, type Offer } from "./launch-offer.ts";
import { pinnedDecision } from "./pinned-launch.ts";
import { isReadOnly } from "./read-only.ts";
import { sessionRiskSignals, withRisk } from "./risk-signals.ts";
import type { Decided } from "./launch-decisions.ts";
import { launchInputsOf } from "./launch-inputs.ts";

const rank = (e: Effort): number => EFFORTS.indexOf(e);

/** Highest offered level at or below `target`, else the lowest offered above it; no offer keeps it. */
export function clampEffort(target: Effort, offered: readonly Effort[]): Effort {
  if (offered.length === 0 || offered.includes(target)) return target;
  const below = offered.filter((e) => rank(e) < rank(target));
  const pick = below.length > 0 ? below : offered;
  return pick.reduce((a, b) =>
    below.length > 0 ? (rank(b) > rank(a) ? b : a) : rank(b) < rank(a) ? b : a,
  );
}

const sessionKind = (r: SessionRecord): DecisionContext["sessionKind"] =>
  r.role === "main" || r.role === "shaping" ? r.role : "subagent";

function request(
  r: SessionRecord,
  work: Work,
  settings: { mode: ProjectMode; frontier: boolean },
  candidates: readonly RuleCandidate[],
): SessionDecisionRequest {
  const implementerModel =
    work.kind === "reviewer" || work.kind === "verifier" ? work.implementerModel : undefined;
  return {
    requestId: `session:${r.id}:launch`,
    role: r.role,
    ...(r.phaseKind === null ? {} : { phaseKind: r.phaseKind }),
    needs: workProfile(work),
    mode: settings.mode,
    frontierAllowed: settings.frontier,
    attempt: r.attempt,
    triedModels: r.triedModels,
    ...(implementerModel === undefined ? {} : { implementerModel }),
    candidates,
    offeredEfforts: [...new Set(candidates.flatMap((c) => c.efforts ?? []))],
    offeredTiers: offeredTiersFor(settings.frontier),
    ...(r.brief === undefined ? {} : { brief: r.brief }),
    facts: workFactsOf(work, r.priority),
  };
}

export type Launch = {
  /** `undefined`: no eligible or free candidate, or no sandbox; the session stays pending. */
  readonly decided: Decided | undefined;
  /** The decision is the session's pin, to be made again at every attempt. */
  readonly pinned?: boolean;
  /** Agents dropped because their profile cannot enforce read-only roles. */
  readonly leftOut: readonly AgentId[];
  /** Why no read-only session can run on this host. */
  readonly blocked?: string;
  /**
   * No model can serve the session: none is eligible, whatever slots are held, or no eligible one is
   * busy and none can be chosen.
   */
  readonly noModel?: boolean;
};

/** A rejected read counts as off, so the session still launches. */
async function independenceOf(core: PoolCore): Promise<boolean> {
  try {
    return await core.deps.appSettings.reviewerIndependence();
  } catch (error) {
    core.deps.logger.warn("reviewer independence unavailable, using false", {
      error: errorName(error),
    });
    return false;
  }
}

export async function decideLaunch(core: PoolCore, r: SessionRecord): Promise<Launch> {
  const { deps } = core;
  if (isReadOnly(r)) {
    const sandbox = await deps.sandbox.check();
    if (!sandbox.ok) return { decided: undefined, leftOut: [], blocked: sandbox.reason };
  }
  const settings = await deps.projects.settings(r.projectId);
  const offer = await offerFor(core, r, settings);
  const { eligible, free, leftOut } = offer;
  if (eligible.length === 0) return { decided: undefined, leftOut, noModel: true };
  const pin = pinnedDecision(r, eligible);
  if (pin !== undefined) {
    const decided = await clamped(core, r, eligible, pin, pin.decisionId);
    return { decided, leftOut, pinned: true };
  }
  const anyBusy = offer.busy.length > 0;
  if (free.length === 0) return { decided: undefined, leftOut, noModel: !anyBusy };
  const decided = await decideUnlessRefused(core, r, settings, offer);
  return { decided, leftOut, noModel: decided === undefined && !anyBusy };
}

type ProjectSettingsOfLaunch = {
  readonly mode: ProjectMode;
  readonly frontier: boolean;
  readonly emptyTier: EmptyTier;
};

/**
 * Asks for a decision, unless the decider list already found no candidate for the same inputs; a new
 * such refusal is kept. The inputs are taken before the question, so a change during it asks again.
 */
async function decideUnlessRefused(
  core: PoolCore,
  r: SessionRecord,
  settings: ProjectSettingsOfLaunch,
  offer: Pick<Offer, "free" | "busy">,
): Promise<Decided | undefined> {
  const reviewerIndependence = await independenceOf(core);
  const signals = await sessionRiskSignals(core, r);
  const inputs = launchInputsOf({
    free: offer.free,
    busy: offer.busy,
    mode: settings.mode,
    frontier: settings.frontier,
    emptyTier: settings.emptyTier,
    reviewerIndependence,
    priority: r.priority,
    signals,
    cutPoints: core.decisions.cutPoints(),
  });
  if (core.decisions.isRefused(r.id, inputs)) return undefined;
  const asked = { ...settings, reviewerIndependence };
  const decided = await decideAmong(core, r, signals, asked, offer);
  if (decided !== "no-candidate") return decided;
  core.decisions.keepRefusal(r.id, inputs);
  return undefined;
}

/** `no-candidate` is the refusal of the decider list; other failures are `undefined`. */
async function decideAmong(
  core: PoolCore,
  r: SessionRecord,
  signals: readonly RiskSignal[],
  settings: ProjectSettingsOfLaunch & { readonly reviewerIndependence: boolean },
  offer: Pick<Offer, "free" | "busy">,
): Promise<Decided | "no-candidate" | undefined> {
  const { deps } = core;
  const { emptyTier, reviewerIndependence } = settings;
  const { free: candidates, busy } = offer;
  const work = withRisk(r.work, signals);
  const rules = () =>
    (deps.sessionRules ?? decideSessionByRules)({
      work,
      candidates,
      mode: settings.mode,
      frontierAllowed: settings.frontier,
      recentScores: [],
      emptyTier,
      busy,
      reviewerIndependence,
    });
  const req = request(r, work, settings, candidates);
  const ctx: DecisionContext = {
    projectId: r.projectId,
    ...(r.subject.kind === "change" ? { changeId: r.subject.id } : {}),
    sessionId: r.id,
    mode: settings.mode,
    riskSignals: signals,
    supportedEfforts: req.offeredEfforts,
    sessionKind: sessionKind(r),
    breaksCache: false,
    triggers: [],
    current: "medium",
    highest: "max",
    emptyTier,
    busyTiers: [...new Set(busy.map((c) => c.tier))],
    reviewerIndependence,
  };
  const decided = await deps.deciders.decideSession(req, ctx, rules);
  if (decided.ok) {
    return clamped(core, r, candidates, decided.value.value, decisionIdOf(decided.value.recordId));
  }
  if (decided.error.code === "no-candidate") return "no-candidate";
  const fallback = rules();
  return fallback.ok ? clamped(core, r, candidates, fallback.value, null) : undefined;
}

/**
 * A pinned effort replaces the chosen one and is clamped to what the model offers; a chosen one is
 * clamped to the efforts its candidate was offered with.
 */
async function clamped(
  core: PoolCore,
  r: SessionRecord,
  candidates: readonly RuleCandidate[],
  chosen: { model: ModelRef; effort: Effort },
  decisionId: Decided["decisionId"],
): Promise<Decided> {
  const listed = candidates.find((c) => sameModel(c.model, chosen.model))?.efforts;
  const offered =
    r.pin === null && listed !== undefined
      ? listed
      : await core.deps.pools.offeredEfforts(chosen.model);
  const effort = clampEffort(r.pin?.effort ?? chosen.effort, offered);
  return { model: chosen.model, effort, decisionId };
}
