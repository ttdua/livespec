import {
  ok,
  type DomainError,
  type DomainEvent,
  type RequestId,
  type Result,
} from "@livespec/contracts";
import type { Change, ChangeErrorCode, ChangeState, Flow, FlowPhase } from "./change.ts";
import {
  advance,
  makeEvent,
  makeStep,
  refuse,
  requireStarted,
  type Facts,
  type NewStep,
  type Outcome,
} from "./decision.ts";
import { enterPhase } from "./phase-entry.ts";

type StartedState = Extract<ChangeState, { stage: "started" }>;

export type ReturnInput = Readonly<{
  phaseId: string;
  reason: string;
  stuck?: "allowing" | "not-allowing" | "pending";
  /** The Stuck request behind `stuck`; an allowing move records it so it cannot be reused. */
  stuckRequestId?: RequestId;
  /** A `stuck-raised` row exists since the last allowing return (the current episode). */
  stuckAlreadyRaised: boolean;
  /** Stuck requests already used to pass the cap; each one started a new budget. */
  spentEpisodes?: number;
}>;

export type ReturnDecision =
  | ({ kind: "moved" } & Outcome)
  | {
      kind: "cap-reached";
      iterations: number;
      steps: readonly NewStep[];
      events: readonly DomainEvent[];
    };

type ReturnResult = Result<ReturnDecision, DomainError<ChangeErrorCode>>;

function validate(state: StartedState, flow: Flow, input: ReturnInput) {
  if (state.paused) return refuse("change-paused", "the change is paused");
  if (input.reason.trim() === "") {
    return refuse("invalid-change", "the reason is empty", {
      issues: [{ path: "reason", message: "must not be empty" }],
    });
  }
  const target = flow.phases.findIndex((p) => p.id === input.phaseId);
  const current = flow.phases.findIndex((p) => p.id === state.phase.phaseId);
  if (target === -1 || target >= current) {
    return refuse("invalid-return-target", "the target is not an earlier phase of the flow");
  }
  return undefined;
}

function capReached(
  change: Change,
  state: StartedState,
  flow: Flow,
  input: ReturnInput,
  f: Facts,
): ReturnDecision {
  // Total change iterations over every budget, so each episode raises its own request.
  const iterations = (input.spentEpisodes ?? 0) * flow.changeIterations + state.changeIterations;
  if (input.stuckAlreadyRaised) return { kind: "cap-reached", iterations, steps: [], events: [] };
  return {
    kind: "cap-reached",
    iterations,
    steps: [makeStep(change, "stuck-raised", f, { detail: String(iterations) })],
    events: [
      makeEvent(f, change, "change.step-recorded", { changeId: change.id, step: "stuck-raised" }),
    ],
  };
}

function move(
  change: Change,
  state: StartedState,
  flow: Flow,
  target: FlowPhase,
  input: ReturnInput,
  count: number,
  f: Facts,
  usedRequest?: RequestId,
): ReturnDecision {
  const firstPlan = flow.phases.findIndex((p) => p.kind === "plan");
  const targetIndex = flow.phases.indexOf(target);
  const entered = enterPhase(state, target);
  const next: StartedState = {
    ...entered,
    changeIterations: count,
    leftPlan: firstPlan !== -1 && targetIndex <= firstPlan ? false : state.leftPlan,
  };
  const { iteration } = next.phase;
  return {
    kind: "moved",
    change: advance(change, { state: next }),
    steps: [
      makeStep(change, "phase-returned", f, {
        phaseId: target.id,
        phaseKind: target.kind,
        iteration,
        reason: input.reason,
        ...(usedRequest && { detail: usedRequest }),
      }),
    ],
    events: [
      makeEvent(f, change, "change.phase-returned", {
        changeId: change.id,
        phaseId: target.id,
        phaseKind: target.kind,
        iteration,
        reason: input.reason,
      }),
      makeEvent(f, change, "change.phase-entered", {
        changeId: change.id,
        phaseId: target.id,
        phaseKind: target.kind,
      }),
    ],
  };
}

export function decideReturn(
  change: Change,
  flow: Flow,
  input: ReturnInput,
  f: Facts,
): ReturnResult {
  const started = requireStarted(change);
  if (!started.ok) return started;
  const state = started.value;
  const refused = validate(state, flow, input);
  if (refused) return refused;
  const target = flow.phases.find((p) => p.id === input.phaseId);
  if (target === undefined) {
    return refuse("invalid-return-target", "the target is not an earlier phase of the flow");
  }
  const counts = target.kind === "specify" && state.leftPlan;
  if (!counts) return ok(move(change, state, flow, target, input, state.changeIterations, f));
  if (state.changeIterations + 1 <= flow.changeIterations) {
    return ok(move(change, state, flow, target, input, state.changeIterations + 1, f));
  }
  if (input.stuck === "allowing") {
    return ok(move(change, state, flow, target, input, 1, f, input.stuckRequestId));
  }
  if (input.stuck === "pending" || input.stuck === "not-allowing") {
    return refuse("stuck-not-allowing", "the stuck request does not allow the return");
  }
  return ok(capReached(change, state, flow, input, f));
}
