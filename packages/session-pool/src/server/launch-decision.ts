import {
  EFFORTS,
  type AgentId,
  offeredTiersFor,
  sameModel,
  type Effort,
  type ModelCandidate,
  type ModelRef,
  type ProjectMode,
  type SessionDecisionRequest,
  type SessionRole,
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
import { pinnedDecision } from "./pinned-launch.ts";
import { isReadOnly } from "./read-only.ts";
import { sessionRiskSignals, withRisk } from "./risk-signals.ts";
import { roundFourCandidates } from "./round-four.ts";
import type { Decided } from "./launch-decisions.ts";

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

async function withEfforts(
  core: PoolCore,
  candidates: readonly ModelCandidate[],
): Promise<readonly RuleCandidate[]> {
  return Promise.all(
    candidates.map(async (c) => ({
      ...c,
      efforts: await core.deps.pools.offeredEfforts(c.model),
    })),
  );
}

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

/** Read-only roles only run on agents whose profile enforces it. */
async function eligible(
  core: PoolCore,
  r: SessionRecord,
  raw: readonly ModelCandidate[],
): Promise<{ kept: readonly ModelCandidate[]; leftOut: readonly AgentId[] }> {
  if (!isReadOnly(r)) return { kept: raw, leftOut: [] };
  const agents = new Map((await core.deps.pools.listAgents()).map((a) => [a.id, a]));
  const unfit = (c: ModelCandidate): boolean => {
    const agent = agents.get(c.model.agentId);
    return agent !== undefined && core.deps.profiles.forAgent(agent).readOnly === "none";
  };
  const kept = raw.filter((c) => !unfit(c));
  const leftOut = [...new Set(raw.filter(unfit).map((c) => c.model.agentId))];
  return { kept, leftOut };
}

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

type SlotQuery = { readonly role: SessionRole; readonly frontierAllowed: boolean };

type Offer = {
  /** The offered models that have a free slot: those to decide among. */
  readonly free: readonly RuleCandidate[];
  /** An offered model has no free slot. */
  readonly anyBusy: boolean;
};

/**
 * The session's offer. It is made from every eligible model, so a busy one is waited for rather than
 * replaced by a model outside it.
 */
async function offerOf(
  core: PoolCore,
  work: Work,
  eligibleOnes: readonly ModelCandidate[],
  query: SlotQuery,
): Promise<Offer> {
  const rated = await withEfforts(core, eligibleOnes);
  const offered = roundFourCandidates(work, rated, query.frontierAllowed);
  const available = await core.deps.pools.candidates(query);
  const free = offered.filter((c) => available.some((a) => sameModel(a.model, c.model)));
  return { free, anyBusy: free.length < offered.length };
}

export async function decideLaunch(core: PoolCore, r: SessionRecord): Promise<Launch> {
  const { deps } = core;
  if (isReadOnly(r)) {
    const sandbox = await deps.sandbox.check();
    if (!sandbox.ok) return { decided: undefined, leftOut: [], blocked: sandbox.reason };
  }
  const settings = await deps.projects.settings(r.projectId);
  const query = { role: r.role, frontierAllowed: settings.frontier };
  const { kept, leftOut } = await eligible(core, r, await deps.pools.eligibleModels(query));
  if (kept.length === 0) return { decided: undefined, leftOut, noModel: true };
  const pin = pinnedDecision(r, kept);
  if (pin !== undefined) {
    const decided = await clamped(core, r, kept, pin, pin.decisionId);
    return { decided, leftOut, pinned: true };
  }
  const { free, anyBusy } = await offerOf(core, r.work, kept, query);
  if (free.length === 0) return { decided: undefined, leftOut, noModel: !anyBusy };
  const reviewerIndependence = await independenceOf(core);
  const signals = await sessionRiskSignals(core, r);
  const work = withRisk(r.work, signals);
  const decided = await decideAmong(
    core,
    r,
    work,
    signals,
    { ...settings, reviewerIndependence },
    free,
  );
  return { decided, leftOut, noModel: decided === undefined && !anyBusy };
}

async function decideAmong(
  core: PoolCore,
  r: SessionRecord,
  work: Work,
  signals: readonly RiskSignal[],
  settings: {
    mode: ProjectMode;
    frontier: boolean;
    allowTierDown: boolean;
    reviewerIndependence: boolean;
  },
  candidates: readonly RuleCandidate[],
): Promise<Decided | undefined> {
  const { deps } = core;
  const { allowTierDown, reviewerIndependence } = settings;
  const rules = () =>
    (deps.sessionRules ?? decideSessionByRules)({
      work,
      candidates,
      mode: settings.mode,
      frontierAllowed: settings.frontier,
      recentScores: [],
      allowTierDown,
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
    allowTierDown,
    reviewerIndependence,
  };
  const decided = await deps.deciders.decideSession(req, ctx, rules);
  if (decided.ok) {
    return clamped(core, r, candidates, decided.value.value, decisionIdOf(decided.value.recordId));
  }
  if (decided.error.code === "no-candidate") return undefined;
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
