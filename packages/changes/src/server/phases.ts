import { err, ok, type ChangeId, type RequestId, type Span } from "@livespec/contracts";
import type { Actor, Change, ExitIssue, Flow, TimelineStep } from "../domain/change.ts";
import type { ExitFacts } from "../domain/exit-issues.ts";
import {
  decideMerge,
  decideNextPhase,
  mergeBlockers,
  phaseIncomplete,
  type MoveDecision,
} from "../domain/phase-moves.ts";
import { decideReturn } from "../domain/return.ts";
import type { ReturnOutcome, ReturnRequest } from "./changes-service.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import {
  NO_FLOW,
  gatherExitFacts,
  pinnedFlow,
  unmergedDependencies,
  type PhaseFacts,
} from "./gather-exit-facts.ts";
import { closeMainSession } from "./port-effects.ts";
import { deliverPhaseEntry } from "./phase-entry.ts";
import type { BoundPorts, ChangeClosing } from "./ports.ts";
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

/** The effect of a merge; a merge that the closing port refuses writes nothing. */
async function fromMerge(
  decision: ReturnType<typeof decideMerge>,
  closing: ChangeClosing,
  change: Change,
  sha: string,
): Promise<Effect<Change>> {
  const effect = fromMove(decision);
  if (!effect.result.ok) return effect;
  const { id: changeId, projectId } = change;
  const issues = await closing.merged({ projectId, changeId, sha });
  return issues.length === 0 ? effect : refused(phaseIncomplete(issues));
}

export async function recordMerge(deps: ChangesServiceDeps, span: Span, id: ChangeId, sha: string) {
  const ran = await runCommand<PhaseFacts, Change>(deps, span, id, {
    actor: "application",
    gather: (change) => gatherExitFacts(deps, change),
    decide: async (change, facts, { f, closing, repo }) => {
      const exit = { ...facts.exit, unmerged: await unmergedDependencies(repo, change) };
      return fromMerge(decideMerge(change, facts.flow, exit, sha, f), closing, change, sha);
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
  stuck?: "allowing" | "not-allowing" | "pending";
  stuckRequestId?: RequestId;
  stuckAlreadyRaised: boolean;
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

/** The answer of the given request; a request of an earlier episode never allows again. */
async function stuckAnswer(
  deps: ChangesServiceDeps,
  change: Change,
  episode: StuckEpisode,
  id: RequestId | undefined,
) {
  if (id === undefined) return undefined;
  if (episode.spent.has(id)) return "not-allowing" as const;
  return deps.stuck.answer({ changeId: change.id, id });
}

async function gatherReturnFacts(
  deps: ChangesServiceDeps,
  change: Change,
  stuckRequestId: RequestId | undefined,
): Promise<ChangeResult<ReturnFacts>> {
  const state = change.state;
  // decideReturn refuses a change that is not started before reading the facts.
  if (state.stage !== "started") {
    return ok({ flow: NO_FLOW, stuckAlreadyRaised: false, spentEpisodes: 0 });
  }
  const flow = await pinnedFlow(deps, state.pin.versionId);
  if (!flow.ok) return flow;
  const episode = stuckEpisode(await readRepo(deps).timeline(change.id));
  const stuck = await stuckAnswer(deps, change, episode, stuckRequestId);
  return ok({
    flow: flow.value,
    ...(stuck && { stuck }),
    ...(stuckRequestId && { stuckRequestId }),
    stuckAlreadyRaised: episode.raised,
    spentEpisodes: episode.spent.size,
  });
}

/**
 * The effect of a return, refused while the change's merge is being completed; one that moves
 * withdraws the open gates of the change, an over-cap one raises its Stuck request.
 */
async function fromReturn(
  decision: ReturnType<typeof decideReturn>,
  { stuck, closing, gates }: BoundPorts,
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
  const requestId = await stuck.raise({
    changeId,
    iterations: value.iterations,
    reason: request.reason,
  });
  return { steps, events, result: ok({ kind: "stuck-raised", requestId }) };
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
    gather: (change) => gatherReturnFacts(deps, change, request.stuckRequestId),
    decide: (change, facts, ctx) => {
      const input = {
        phaseId: request.phaseId,
        reason: request.reason,
        ...(facts.stuck && { stuck: facts.stuck }),
        ...(facts.stuckRequestId && { stuckRequestId: facts.stuckRequestId }),
        stuckAlreadyRaised: facts.stuckAlreadyRaised,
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
