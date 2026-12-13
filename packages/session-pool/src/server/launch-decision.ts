import {
  EFFORTS,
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
import type { LaunchIntent } from "./intents.ts";

export type Decided = { readonly model: ModelRef; readonly effort: Effort };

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
  };
}

/** `undefined`: no eligible candidate, the session stays pending. */
export async function decideLaunch(
  core: PoolCore,
  r: SessionRecord,
  intent: LaunchIntent,
): Promise<Decided | undefined> {
  const { deps } = core;
  const settings = await deps.projects.settings(r.projectId);
  const raw = await deps.pools.candidates({ role: r.role, frontierAllowed: settings.frontier });
  if (raw.length === 0) return undefined;
  const candidates = await withEfforts(core, raw);
  const rules = decideSessionByRules({
    work: r.work,
    candidates,
    mode: settings.mode,
    frontierAllowed: settings.frontier,
    recentScores: [],
  });
  if (!rules.ok) return undefined;
  let chosen: Decided = { model: rules.value.model, effort: rules.value.effort };
  if (intent.userModel === undefined) {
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
    };
    const decided = await deps.deciders.decideSession(req, ctx, () => rules.value);
    if (decided.ok)
      chosen = { model: decided.value.value.model, effort: decided.value.value.effort };
  } else {
    chosen = { model: intent.userModel, effort: chosen.effort };
  }
  const offered = await deps.pools.offeredEfforts(chosen.model);
  return { model: chosen.model, effort: clampEffort(intent.userEffort ?? chosen.effort, offered) };
}
