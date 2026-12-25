import {
  domainError,
  ok,
  type DomainError,
  type DomainEvent,
  type Result,
} from "@livespec/contracts";
import type { Change, ChangeErrorCode, ChangeState, ExitIssue, Flow } from "./change.ts";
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
import { exitIssues, type ExitFacts } from "./exit-issues.ts";
import { enterPhase } from "./phase-entry.ts";

type StartedState = Extract<ChangeState, { stage: "started" }>;

export type MoveDecision =
  | ({ kind: "moved" } & Outcome)
  | {
      kind: "refused";
      error: DomainError<"phase-incomplete">;
      steps: readonly NewStep[];
      events: readonly DomainEvent[];
    };

type MoveResult = Result<MoveDecision, DomainError<ChangeErrorCode>>;

/** The refusal of a move out of the current phase, with every failing condition. */
export const phaseIncomplete = (issues: readonly ExitIssue[]): DomainError<"phase-incomplete"> =>
  domainError("phase-incomplete", "the phase has failing exit conditions", { issues });

function refusal(
  change: Change,
  state: StartedState,
  issues: readonly ExitIssue[],
  waitRecorded: boolean,
  f: Facts,
): MoveDecision {
  const error = phaseIncomplete(issues);
  const unmerged = issues.filter((i) => i.source === "dependency");
  if (unmerged.length === 0 || waitRecorded)
    return { kind: "refused", error, steps: [], events: [] };
  const step = makeStep(change, "dependency-wait", f, {
    phaseId: state.phase.phaseId,
    phaseKind: state.phase.kind,
    iteration: state.phase.iteration,
    detail: unmerged.map((i) => i.subject).join(","),
  });
  const event = makeEvent(f, change, "change.step-recorded", {
    changeId: change.id,
    step: "dependency-wait",
  });
  return { kind: "refused", error, steps: [step], events: [event] };
}

export function decideNextPhase(
  change: Change,
  flow: Flow,
  facts: ExitFacts,
  f: Facts,
): MoveResult {
  const started = requireStarted(change);
  if (!started.ok) return started;
  const state = started.value;
  if (state.paused) return refuse("change-paused", "the change is paused");
  const index = flow.phases.findIndex((p) => p.id === state.phase.phaseId);
  const current = flow.phases[index];
  if (!current) return refuse("pack-not-installed", "the current phase is not in the pinned flow");
  const target = flow.phases[index + 1];
  if (!target) return refuse("last-phase", "the change is in the last phase");
  const issues = exitIssues(change, flow, facts);
  if (issues.length > 0) return ok(refusal(change, state, issues, facts.waitRecorded, f));
  const entered = enterPhase(state, target);
  const next: StartedState = { ...entered, leftPlan: state.leftPlan || current.kind === "plan" };
  return ok({
    kind: "moved",
    change: advance(change, { state: next }),
    steps: [
      makeStep(change, "phase-entered", f, {
        phaseId: target.id,
        phaseKind: target.kind,
        iteration: next.phase.iteration,
      }),
    ],
    events: [
      makeEvent(f, change, "change.phase-entered", {
        changeId: change.id,
        phaseId: target.id,
        phaseKind: target.kind,
      }),
    ],
  });
}

type MergeBlockers = Readonly<{ state: StartedState; issues: readonly ExitIssue[] }>;

/** The ship phase of the change and every exit condition that keeps its merge from being recorded. */
export function mergeBlockers(
  change: Change,
  flow: Flow,
  facts: ExitFacts,
): Result<MergeBlockers, DomainError<ChangeErrorCode>> {
  const state = change.state;
  if (state.stage !== "started" || state.phase.kind !== "ship") {
    return refuse("not-in-ship-phase", "the change is not in a ship phase");
  }
  return ok({ state, issues: exitIssues(change, flow, facts, true) });
}

export function decideMerge(
  change: Change,
  flow: Flow,
  facts: ExitFacts,
  sha: string,
  f: Facts,
): MoveResult {
  const blockers = mergeBlockers(change, flow, facts);
  if (!blockers.ok) return blockers;
  const { state, issues } = blockers.value;
  if (issues.length > 0) return ok(refusal(change, state, issues, facts.waitRecorded, f));
  const closed: ChangeState = {
    stage: "closed",
    outcome: { kind: "merged", sha },
    pin: state.pin,
    phase: state.phase,
    startedAt: state.startedAt,
    closedAt: f.now,
  };
  return ok({
    kind: "moved",
    change: advance(change, { state: closed }),
    steps: [makeStep(change, "merged", f, { detail: sha })],
    events: [makeEvent(f, change, "change.merged", { changeId: change.id, sha })],
  });
}
