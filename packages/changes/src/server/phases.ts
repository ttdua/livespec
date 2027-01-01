import { err, ok, type ChangeId, type Span } from "@livespec/contracts";
import type { Actor, Change, ExitIssue, Flow, TimelineStep } from "../domain/change.ts";
import type { ExitFacts } from "../domain/exit-issues.ts";
import {
  decideMerge,
  decideNextPhase,
  mergeBlockers,
  phaseIncomplete,
  type MoveDecision,
} from "../domain/phase-moves.ts";
import { capIterations, decideReturn, type LatestStuck } from "../domain/return.ts";
import type { ReturnOutcome, ReturnRequest } from "./changes-service.ts";
import { unblockedBy } from "./dependents.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import {
  NO_FLOW,
  gatherExitFacts,
  pinnedFlow,
  unmergedDependencies,
  type PhaseFacts,
} from "./gather-exit-facts.ts";
import { messageEffect } from "./messages.ts";
import { closeMainSession } from "./port-effects.ts";
import { deliverPhaseEntry } from "./phase-entry.ts";
import type { BoundPorts } from "./ports.ts";
import {
  mergeInProgress,
  notFound,
  refused,
  runCommand,
  type ChangeResult,
  type Effect,
  type UnitContext,
} from "./run-command.ts";

function fromMove(decision: ReturnType<typeof decideNextPhase>): Effect<Change> {
  if (!decision.ok) return refused(decision.error);
  const move: MoveDecision = decision.value;
  if (move.kind === "refused") {
    return { steps: move.steps, events: move.events, result: err(move.error) };
  }
  return { next: move.change, steps: move.steps, events: move.events, result: ok(move.change) };
}

/** The exit facts with what the transaction of the move sees: the delta, dependencies and plan. */
async function exitFactsInUnit(
  change: Change,
  { exit, planRevision }: PhaseFacts,
  { repo, deltas, plans }: UnitContext,
): Promise<ExitFacts> {
  return {
    ...exit,
    hasDelta: await deltas.has(change.id),
    unmerged: await unmergedDependencies(repo, change),
    isPlanRevised: (await plans.current(change.id)) !== planRevision,
  };
}

/** The effect of a move forward; one that is made withdraws the open gates of the change. */
async function fromNextPhase(
  decision: ReturnType<typeof decideNextPhase>,
  { gates }: BoundPorts,
): Promise<Effect<Change>> {
  const effect = fromMove(decision);
  const state = effect.next?.state;
  if (effect.next === undefined || state?.stage !== "started") return effect;
  await gates.withdrawOpen(effect.next.id, `the change moved to ${state.phase.phaseId}`);
  return effect;
}

export async function nextPhase(deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) {
  const ran = await runCommand<PhaseFacts, Change>(deps, span, id, {
    actor,
    gather: (change) => gatherExitFacts(deps, change),
    decide: async (change, facts, ctx) => {
      const exit = await exitFactsInUnit(change, facts, ctx);
      return fromNextPhase(decideNextPhase(change, facts.flow, exit, ctx.f), ctx);
    },
  });
  if (ran.result.ok) await deliverPhaseEntry(deps, ran.result.value, { milestone: true });
  return ran.result;
}

/**
 * The effect of a merge with the messages to the changes it unblocks; a merge that the closing
 * port refuses writes nothing.
 */
async function fromMerge(
  decision: ReturnType<typeof decideMerge>,
  { closing, repo }: UnitContext,
  change: Change,
  sha: string,
): Promise<Effect<Change>> {
  const effect = fromMove(decision);
  if (!effect.result.ok) return effect;
  const merged = effect.result.value;
  const { id: changeId, projectId } = change;
  const issues = await closing.merged({ projectId, changeId, sha });
  if (issues.length > 0) return refused(phaseIncomplete(issues));
  const unblocked = await unblockedBy(repo, merged);
  return { ...effect, effects: unblocked.map((u) => messageEffect(u.change.id, u.cause)) };
}

export async function recordMerge(deps: ChangesServiceDeps, span: Span, id: ChangeId, sha: string) {
  const ran = await runCommand<PhaseFacts, Change>(deps, span, id, {
    actor: "application",
    gather: (change) => gatherExitFacts(deps, change),
    decide: async (change, facts, ctx) => {
      const exit = { ...facts.exit, unmerged: await unmergedDependencies(ctx.repo, change) };
      return fromMerge(decideMerge(change, facts.flow, exit, sha, ctx.f), ctx, change, sha);
    },
  });
  if (ran.result.ok && ran.before !== undefined) await closeMainSession(deps, ran.before);
  return ran.result;
}

/** Every failing exit condition that `recordMerge` would report now; writes nothing. */
export async function mergeIssues(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
): Promise<ChangeResult<readonly ExitIssue[]>> {
  const change = await readRepo(deps).get(id);
  if (change === undefined) return notFound(id);
  span.setAttribute("project.id", change.projectId);
  const facts = await gatherExitFacts(deps, change);
  if (!facts.ok) return facts;
  const blockers = mergeBlockers(change, facts.value.flow, facts.value.exit);
  return blockers.ok ? ok(blockers.value.issues) : blockers;
}

type ReturnFacts = Readonly<{
  flow: Flow;
  latest?: LatestStuck;
  /** Stuck requests already used to pass the cap. */
  spentEpisodes: number;
}>;

type StuckEpisode = Readonly<{
  /** Requests already used to pass the cap; each closed one episode. */
  spent: ReadonlySet<string>;
  /** A `stuck-raised` row exists since the last used request. */
  raised: boolean;
}>;

/** The current Stuck episode: it starts after the last return that used an allowing request. */
export function stuckEpisode(steps: readonly TimelineStep[]): StuckEpisode {
  const spent = new Set<string>();
  let raised = false;
  for (const step of steps) {
    if (step.kind === "phase-returned" && step.detail !== undefined) {
      spent.add(step.detail);
      raised = false;
    } else if (step.kind === "stuck-raised") raised = true;
  }
  return { spent, raised };
}

async function gatherReturnFacts(
  deps: ChangesServiceDeps,
  change: Change,
): Promise<ChangeResult<ReturnFacts>> {
  const state = change.state;
  if (state.stage !== "started") return ok({ flow: NO_FLOW, spentEpisodes: 0 });
  const flow = await pinnedFlow(deps, state.pin.versionId);
  if (!flow.ok) return flow;
  const spentEpisodes = stuckEpisode(await readRepo(deps).timeline(change.id)).spent.size;
  const iterations = capIterations(state, flow.value, spentEpisodes);
  const latest = await deps.stuck.latest({ changeId: change.id, iterations });
  return ok({ flow: flow.value, spentEpisodes, ...(latest && { latest }) });
}

/**
 * The effect of a return, refused while the change's merge is being completed. One that moves
 * withdraws the open gates of the change. An over-cap one raises its Stuck request and stores the
 * `stuck-raised` row, unless the episode has one and the request was not asked again.
 */
async function fromReturn(
  decision: ReturnType<typeof decideReturn>,
  { stuck, closing, gates, repo }: UnitContext,
  change: Change,
  request: ReturnRequest,
): Promise<Effect<ReturnOutcome>> {
  if (!decision.ok) return refused(decision.error);
  const { id: changeId, projectId } = change;
  if ((await closing.returned({ projectId, changeId })) !== "done") return mergeInProgress();
  const value = decision.value;
  const { steps, events } = value;
  if (value.kind === "moved") {
    await gates.withdrawOpen(changeId, `the change returned to ${request.phaseId}`);
    return {
      next: value.change,
      steps,
      events,
      result: ok({ kind: "moved", change: value.change }),
    };
  }
  const { iterations } = value;
  const raised = await stuck.raise({ changeId, iterations, reason: request.reason });
  const episode = stuckEpisode(await repo.timeline(changeId));
  const row =
    episode.raised && raised.was !== "again" ? { steps: [], events: [] } : { steps, events };
  return { ...row, result: ok({ kind: "stuck-raised", requestId: raised.id }) };
}

export async function returnToPhase(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  request: ReturnRequest,
  actor: Actor,
): Promise<ChangeResult<ReturnOutcome>> {
  const ran = await runCommand<ReturnFacts, ReturnOutcome>(deps, span, id, {
    actor,
    gather: (change) => gatherReturnFacts(deps, change),
    decide: (change, facts, ctx) => {
      const input = {
        phaseId: request.phaseId,
        reason: request.reason,
        ...(facts.latest && { latest: facts.latest }),
        ...(request.stuckRequestId && { named: request.stuckRequestId }),
        spentEpisodes: facts.spentEpisodes,
      };
      const decision = decideReturn(change, facts.flow, input, ctx.f);
      return fromReturn(decision, ctx, change, request);
    },
  });
  if (ran.result.ok && ran.result.value.kind === "moved") {
    const from = ran.before?.state.stage === "started" ? ran.before.state.phase.phaseId : undefined;
    await deliverPhaseEntry(deps, ran.result.value.change, {
      milestone: true,
      ...(from !== undefined && { returnedFrom: { phaseId: from, reason: request.reason } }),
    });
  }
  return ran.result;
}
