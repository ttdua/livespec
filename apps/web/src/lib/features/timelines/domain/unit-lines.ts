import type { RoundView } from "@livespec/reviews";
import type { Receipt, UnitView } from "@livespec/units";
import { isReviewSettled } from "./review-row.ts";
import { reviewKey, unitStepKey } from "./row-keys.ts";
import type { ChangeFacts, UnitLine, UnitStep } from "./types.ts";

/** Which unit steps one timeline row holds. */
export type UnitWindow = Readonly<{
  /** Epoch ms; receipts from `from` up to, not including, `to`. */
  from: number;
  to: number;
  holdsRound: (round: RoundView) => boolean;
  /** Also list the units still to do that have no step in the window. */
  listsPending: boolean;
}>;

type PlacedStep = Readonly<{ step: UnitStep; time: number; round?: RoundView }>;

/** The finish that ended the start `receipt`: the unit's next receipt. */
export function finishOf(unit: UnitView, receipt: Receipt): Receipt | undefined {
  const next = unit.receipts.find((r) => r.seq > receipt.seq);
  return next?.kind === "finish" ? next : undefined;
}

function startName(unit: UnitView, start: Receipt): UnitStep["name"] {
  const last = unit.receipts.findLast((r) => r.kind === "finish" && r.seq < start.seq);
  if (last === undefined) return "implement";
  return last.outcome === "red" ? "retry" : "fix";
}

function startOutcome(facts: ChangeFacts, unit: UnitView, start: Receipt): UnitStep["outcome"] {
  const finish = finishOf(unit, start);
  if (finish !== undefined) return finish.outcome;
  const active =
    facts.change.state.stage === "started" &&
    !unit.dropped &&
    start.digest === unit.digest &&
    unit.receipts.at(-1) === start;
  return active ? "running" : "stopped";
}

function workSteps(facts: ChangeFacts, unit: UnitView): readonly PlacedStep[] {
  return unit.receipts
    .filter((r) => r.kind === "start")
    .map((start) => {
      const outcome = startOutcome(facts, unit, start);
      const step: UnitStep = {
        key: unitStepKey(unit.id, start.seq),
        name: startName(unit, start),
        outcome,
        at: start.at.toISOString(),
        ...(start.sessionId === undefined ? {} : { sessionId: start.sessionId }),
        final: outcome !== "running",
      };
      return { step, time: start.at.getTime() };
    });
}

function roundOutcome(round: RoundView): UnitStep["outcome"] {
  if (round.state === "open") return "running";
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
        sessionId: round.reviewerSession,
        final: isReviewSettled(round),
      };
      return { step, time: round.openedAt.getTime(), round };
    });
}

function waitsFor(facts: ChangeFacts, unit: UnitView): readonly string[] {
  if (unit.dropped || unit.status !== "blocked") return [];
  const done = new Set(facts.units.units.filter((u) => u.status === "done").map((u) => u.name));
  return unit.contract.depends.filter((name) => !done.has(name));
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
          status: unit.dropped ? "dropped" : unit.status,
          waitsFor: waitsFor(facts, unit),
          steps,
        },
      ];
    });
}
