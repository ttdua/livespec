import {
  EFFORTS,
  offeredTiersFor,
  type Effort,
  type ModelCandidate,
  type ModelRef,
  type ProjectMode,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import { decideSessionByRules, workProfile, type RuleCandidate } from "@livespec/decider";
import type { DecisionContext } from "@livespec/decider-system-one/server";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { decisionIdOf } from "./decision-id.ts";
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
  settings: { mode: ProjectMode; frontier: boolean },
  candidates: readonly RuleCandidate[],
): SessionDecisionRequest {
  const implementerModel =
    r.work.kind === "reviewer" || r.work.kind === "verifier" ? r.work.implementerModel : undefined;
  return {
    requestId: `session:${r.id}:launch`,
    role: r.role,
    ...(r.phaseKind === null ? {} : { phaseKind: r.phaseKind }),
    needs: workProfile(r.work),
    mode: settings.mode,
    frontierAllowed: settings.frontier,
    attempt: 1,
    triedModels: [],
    ...(implementerModel === undefined ? {} : { implementerModel }),
    candidates: candidates.map(({ efforts: _efforts, ...c }) => c),
    offeredEfforts: [...new Set(candidates.flatMap((c) => c.efforts ?? []))],
    offeredTiers: offeredTiersFor(settings.frontier),
  };
}

/** `undefined`: no eligible candidate, the session stays pending. */
export async function decideLaunch(core: PoolCore, r: SessionRecord): Promise<Decided | undefined> {
  const { deps } = core;
  const settings = await deps.projects.settings(r.projectId);
  const raw = await deps.pools.candidates({ role: r.role, frontierAllowed: settings.frontier });
  if (raw.length === 0) return undefined;
  const candidates = await withEfforts(core, raw);
  const { allowTierDown } = settings;
  const rules = () =>
    (deps.sessionRules ?? decideSessionByRules)({
      work: r.work,
      candidates,
      mode: settings.mode,
      frontierAllowed: settings.frontier,
      recentScores: [],
      allowTierDown,
    });
  const req = request(r, settings, candidates);
  const ctx: DecisionContext = {
    projectId: r.projectId,
    ...(r.subject.kind === "change" ? { changeId: r.subject.id } : {}),
    sessionId: r.id,
    mode: settings.mode,
    riskSignals: [],
    supportedEfforts: req.offeredEfforts,
    sessionKind: sessionKind(r),
    breaksCache: false,
    current: "medium",
    highest: "max",
    allowTierDown,
  };
  const decided = await deps.deciders.decideSession(req, ctx, rules);
  if (decided.ok) return clamped(core, decided.value.value, decisionIdOf(decided.value.recordId));
  if (decided.error.code === "no-candidate") return undefined;
  const fallback = rules();
  return fallback.ok ? clamped(core, fallback.value, null) : undefined;
}

async function clamped(
  core: PoolCore,
  chosen: { model: ModelRef; effort: Effort },
  decisionId: Decided["decisionId"],
): Promise<Decided> {
  const offered = await core.deps.pools.offeredEfforts(chosen.model);
  return { model: chosen.model, effort: clampEffort(chosen.effort, offered), decisionId };
}
