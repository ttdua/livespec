import { err, ok, type ChangeId, type RequestId, type Span } from "@livespec/contracts";
import type { Actor, Change, Flow, TimelineStep } from "../domain/change.ts";
import { decideMerge, decideNextPhase, type MoveDecision } from "../domain/phase-moves.ts";
import { decideReturn, type ReturnDecision } from "../domain/return.ts";
import type { ReturnOutcome, ReturnRequest } from "./changes-service.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { NO_FLOW, gatherExitFacts, pinnedFlow, type PhaseFacts } from "./gather-exit-facts.ts";
import { closeMainSession } from "./port-effects.ts";
import { deliverPhaseEntry } from "./phase-entry.ts";
import { refused, runCommand, type ChangeResult, type Effect } from "./run-command.ts";

function fromMove(decision: ReturnType<typeof decideNextPhase>): Effect<Change> {
  if (!decision.ok) return refused(decision.error);
  const move: MoveDecision = decision.value;
  if (move.kind === "refused") {
    return { steps: move.steps, events: move.events, result: err(move.error) };
  }
  return { next: move.change, steps: move.steps, events: move.events, result: ok(move.change) };
}

export async function nextPhase(deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) {
  const ran = await runCommand<PhaseFacts, Change>(deps, span, id, {
    actor,
    gather: (change) => gatherExitFacts(deps, change),
    decide: (change, facts, { f }) => fromMove(decideNextPhase(change, facts.flow, facts.exit, f)),
  });
  if (ran.result.ok) await deliverPhaseEntry(deps, ran.result.value, { milestone: true });
  return ran.result;
}

export async function recordMerge(deps: ChangesServiceDeps, span: Span, id: ChangeId, sha: string) {
  const ran = await runCommand<PhaseFacts, Change>(deps, span, id, {
    actor: "application",
    gather: (change) => gatherExitFacts(deps, change),
    decide: (change, facts, { f }) => fromMove(decideMerge(change, facts.flow, facts.exit, sha, f)),
  });
  if (ran.result.ok && ran.before !== undefined) await closeMainSession(deps, ran.before);
  return ran.result;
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

type Returned = Readonly<{ decision: ReturnDecision; reason: string }>;

function fromReturn(decision: ReturnType<typeof decideReturn>, reason: string): Effect<Returned> {
  if (!decision.ok) return refused(decision.error);
  const value = decision.value;
  const next = value.kind === "moved" ? value.change : undefined;
  return {
    ...(next && { next }),
    steps: value.steps,
    events: value.events,
    result: ok({ decision: value, reason }),
  };
}

/** Raises the Stuck request of an over-cap return after commit (idempotent per total count). */
async function afterReturn(
  deps: ChangesServiceDeps,
  id: ChangeId,
  returned: Returned,
): Promise<ReturnOutcome> {
  const { decision } = returned;
  if (decision.kind === "moved") return { kind: "moved", change: decision.change };
  const requestId = await deps.stuck.raise({
    changeId: id,
    iterations: decision.iterations,
    reason: returned.reason,
  });
  return { kind: "stuck-raised", requestId };
}

export async function returnToPhase(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  request: ReturnRequest,
  actor: Actor,
): Promise<ChangeResult<ReturnOutcome>> {
  const ran = await runCommand<ReturnFacts, Returned>(deps, span, id, {
    actor,
    gather: (change) => gatherReturnFacts(deps, change, request.stuckRequestId),
    decide: (change, facts, { f }) => {
      const input = {
        phaseId: request.phaseId,
        reason: request.reason,
        ...(facts.stuck && { stuck: facts.stuck }),
        ...(facts.stuckRequestId && { stuckRequestId: facts.stuckRequestId }),
        stuckAlreadyRaised: facts.stuckAlreadyRaised,
        spentEpisodes: facts.spentEpisodes,
      };
      return fromReturn(decideReturn(change, facts.flow, input, f), request.reason);
    },
  });
  if (!ran.result.ok) return ran.result;
  const outcome = await afterReturn(deps, id, ran.result.value);
  if (outcome.kind === "moved") {
    const from = ran.before?.state.stage === "started" ? ran.before.state.phase.phaseId : undefined;
    await deliverPhaseEntry(deps, outcome.change, {
      milestone: true,
      ...(from !== undefined && { returnedFrom: { phaseId: from, reason: request.reason } }),
    });
  }
  return ok(outcome);
}
