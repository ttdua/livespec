import type { SessionId } from "@livespec/contracts";
import type { RoundView } from "@livespec/reviews";
import type { Receipt, UnitView } from "@livespec/units";
import { isPhaseStep, phaseIndexAt } from "./change-steps.ts";
import { isReviewSettled } from "./review-row.ts";
import { reviewKey, unitStepKey } from "./row-keys.ts";
import { latestOfTask } from "./task-sessions.ts";
import type { ChangeFacts, UnitLine, UnitStep } from "./types.ts";

/** Which unit steps one timeline row holds. */
export type UnitWindow = Readonly<{
  /** Epoch ms; receipts from `from` up to, not including, `to`. */
  from: number;
  to: number;
  holdsRound: (round: RoundView) => boolean;
  /** The row is the current phase, so its lines also show the present state of their unit. */
  isCurrent: boolean;
  /** Also list the units still to do that have no step in the window. */
  listsPending: boolean;
}>;

type PlacedStep = Readonly<{ step: UnitStep; time: number; round?: RoundView }>;

/** The finish that ended `start`: the unit's next receipt. */
function finishOf(unit: UnitView, start: Receipt): Receipt | undefined {
  const next = unit.receipts.find((r) => r.seq > start.seq);
  return next?.kind === "finish" ? next : undefined;
}

/**
 * The finish a step shows, by its first receipt. A start shows the finish of its own phase
 * iteration only; a finish in a later iteration is a step of that one.
 */
export function stepFinish(
  facts: ChangeFacts,
  unit: UnitView,
  receipt: Receipt,
): Receipt | undefined {
  if (receipt.kind === "finish") return receipt;
  const finish = finishOf(unit, receipt);
  if (finish === undefined) return undefined;
  return phaseIndexAt(facts, finish.at) === phaseIndexAt(facts, receipt.at) ? finish : undefined;
}

function startName(unit: UnitView, start: Receipt): UnitStep["name"] {
  const earlier = unit.receipts.filter((r) => r.seq < start.seq);
  if (earlier.length === 0) return "implement";
  return earlier.findLast((r) => r.kind === "finish")?.outcome === "green" ? "fix" : "retry";
}

/** The work begun by `start` can still finish in the phase iteration it began in. */
function isRunning(facts: ChangeFacts, unit: UnitView, start: Receipt): boolean {
  return (
    facts.change.state.stage === "started" &&
    !unit.dropped &&
    start.digest === unit.digest &&
    unit.receipts.at(-1) === start &&
    !facts.steps.some((s) => isPhaseStep(s) && s.at.getTime() > start.at.getTime())
  );
}

/**
 * The latest stored session of the task the fix loop last gave out for `start`. An attempt only
 * reserves its session: it may never be opened, and a restart can replace it under the same task.
 */
function attemptSession(facts: ChangeFacts, unit: UnitView, start: Receipt): SessionId | undefined {
  const next = unit.receipts.find((r) => r.seq > start.seq);
  const attempt = facts.attempts.findLast(
    ({ unitId, openedAt }) =>
      unitId === unit.id &&
      openedAt.getTime() >= start.at.getTime() &&
      (next === undefined || openedAt.getTime() < next.at.getTime()) &&
      phaseIndexAt(facts, openedAt) === phaseIndexAt(facts, start.at),
  );
  if (attempt === undefined) return undefined;
  return facts.sessions.findLast((s) => s.taskId === attempt.taskId)?.id;
}

/** The session that did the work of `start`: the one a receipt names, else that of its attempt. */
function workSession(facts: ChangeFacts, unit: UnitView, start: Receipt): SessionId | undefined {
  return (
    start.sessionId ??
    stepFinish(facts, unit, start)?.sessionId ??
    attemptSession(facts, unit, start)
  );
}

function workStep(
  facts: ChangeFacts,
  unit: UnitView,
  start: Receipt,
  receipt: Receipt,
): PlacedStep {
  const running = isRunning(facts, unit, start);
  const sessionId = receipt.sessionId ?? workSession(facts, unit, start);
  const step: UnitStep = {
    key: unitStepKey(unit.id, receipt.seq),
    name: startName(unit, start),
    outcome: stepFinish(facts, unit, receipt)?.outcome ?? (running ? "running" : "stopped"),
    at: receipt.at.toISOString(),
    ...(sessionId === undefined ? {} : { sessionId }),
    final: !running,
  };
  return { step, time: receipt.at.getTime() };
}

/** One step per start, and one more for a finish in a later phase iteration than its start. */
function workSteps(facts: ChangeFacts, unit: UnitView): readonly PlacedStep[] {
  return unit.receipts
    .filter((r) => r.kind === "start")
    .flatMap((start) => {
      const finish = finishOf(unit, start);
      const isLater = finish !== undefined && stepFinish(facts, unit, start) === undefined;
      return [
        workStep(facts, unit, start, start),
        ...(isLater ? [workStep(facts, unit, start, finish)] : []),
      ];
    });
}

function roundOutcome(round: RoundView): UnitStep["outcome"] {
  if (round.state === "open") return "running";
  if (round.state === "cancelled") return "cancelled";
  return round.findings.length === 0 ? "clean" : "findings";
}

function reviewSteps(facts: ChangeFacts, unit: UnitView): readonly PlacedStep[] {
  const seen = new Set<string | undefined>();
  return facts.rounds
    .filter((r) => r.subject.kind === "unit" && r.subject.unitId === unit.id)
    .toSorted((a, b) => a.openedAt.getTime() - b.openedAt.getTime())
    .map((round) => {
      const name = seen.has(round.persona) ? "re-review" : "review";
      seen.add(round.persona);
      const step: UnitStep = {
        key: reviewKey(round.id),
        name,
        ...(round.persona === undefined ? {} : { persona: round.persona }),
        outcome: roundOutcome(round),
        at: round.openedAt.toISOString(),
        sessionId: latestOfTask(round.reviewerSession, facts.sessions),
        final: isReviewSettled(round),
      };
      return { step, time: round.openedAt.getTime(), round };
    });
}

function waitsFor(facts: ChangeFacts, unit: UnitView): readonly string[] {
  if (unit.status !== "blocked") return [];
  const done = new Set(facts.units.units.filter((u) => u.status === "done").map((u) => u.name));
  return unit.contract.depends.filter((name) => !done.has(name));
}

/** An earlier row keeps its content, so it tells of the unit's present only that it was dropped. */
function presentState(
  facts: ChangeFacts,
  unit: UnitView,
  isCurrent: boolean,
): Pick<UnitLine, "status" | "waitsFor"> {
  if (unit.dropped) return { status: "dropped", waitsFor: [] };
  return isCurrent ? { status: unit.status, waitsFor: waitsFor(facts, unit) } : { waitsFor: [] };
}

const isIn = (window: UnitWindow, placed: PlacedStep): boolean =>
  placed.round === undefined
    ? placed.time >= window.from && placed.time < window.to
    : window.holdsRound(placed.round);

/** The units with steps in the window, in plan order, each step named by the unit's whole history. */
export function unitLines(facts: ChangeFacts, window: UnitWindow): readonly UnitLine[] {
  return facts.units.units
    .toSorted((a, b) => a.position - b.position)
    .flatMap((unit) => {
      const steps = [...workSteps(facts, unit), ...reviewSteps(facts, unit)]
        .filter((placed) => isIn(window, placed))
        .toSorted((a, b) => a.time - b.time)
        .map((placed) => placed.step);
      const pending = window.listsPending && unit.status !== "done";
      if (steps.length === 0 && !pending) return [];
      return [
        {
          unitId: unit.id,
          name: unit.name,
          ...presentState(facts, unit, window.isCurrent),
          steps,
        },
      ];
    });
}
