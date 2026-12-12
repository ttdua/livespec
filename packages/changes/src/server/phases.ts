import { err, ok, type ChangeId, type RequestId, type Span } from "@livespec/contracts";
import type { Actor, Change, ChangeState, Flow } from "../domain/change.ts";
import { decideMerge, decideNextPhase, type MoveDecision } from "../domain/phase-moves.ts";
import { decideReturn, type ReturnDecision } from "../domain/return.ts";
import type { ReturnOutcome, ReturnRequest } from "./changes-service.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { gatherExitFacts, pinnedFlow, type PhaseFacts } from "./gather-exit-facts.ts";
import { closeMainSession } from "./port-effects.ts";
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

type Started = Extract<ChangeState, { stage: "started" }>;

const NO_FLOW: Flow = { phases: [], changeIterations: 0 };

type ReturnFacts = Readonly<{
  flow: Flow;
  stuck?: "allowing" | "not-allowing" | "pending";
  stuckAlreadyRaised: boolean;
}>;

/** A `stuck-raised` row for the change's current change-iteration count. */
async function stuckRaised(deps: ChangesServiceDeps, change: Change, state: Started) {
  const steps = await readRepo(deps).timeline(change.id);
  const count = String(state.changeIterations);
  return steps.some((s) => s.kind === "stuck-raised" && s.detail === count);
}

async function gatherReturnFacts(
  deps: ChangesServiceDeps,
  change: Change,
  stuckRequestId: RequestId | undefined,
): Promise<ChangeResult<ReturnFacts>> {
  const state = change.state;
  // decideReturn refuses a change that is not started before reading the facts.
  if (state.stage !== "started") return ok({ flow: NO_FLOW, stuckAlreadyRaised: false });
  const flow = await pinnedFlow(deps, state.pin.versionId);
  if (!flow.ok) return flow;
  const stuck =
    stuckRequestId === undefined
      ? undefined
      : await deps.stuck.answer({ changeId: change.id, id: stuckRequestId });
  return ok({
    flow: flow.value,
    ...(stuck && { stuck }),
    stuckAlreadyRaised: await stuckRaised(deps, change, state),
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

/** Raises the Stuck request of an over-cap return after commit (idempotent per count). */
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
        stuckAlreadyRaised: facts.stuckAlreadyRaised,
      };
      return fromReturn(decideReturn(change, facts.flow, input, f), request.reason);
    },
  });
  if (!ran.result.ok) return ran.result;
  return ok(await afterReturn(deps, id, ran.result.value));
}
