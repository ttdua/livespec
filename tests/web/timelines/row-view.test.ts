import { describe, expect, test } from "bun:test";
import {
  mayHoldChips,
  outcomeLabel,
  rowMark,
  unitLineKey,
  unitLineView,
  unitStepTitle,
  type TimelineRow,
  type UnitLine,
  type UnitStep,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";

const rowOf = (over: Partial<TimelineRow>): TimelineRow => ({
  key: "s1",
  kind: "phase",
  title: "Build",
  actor: "agent",
  at: "2026-01-01T12:00:00.000Z",
  waiting: false,
  final: false,
  children: [],
  units: [],
  ...over,
});
const stepOf = (name: UnitStep["name"], outcome: UnitStep["outcome"], persona?: string) => ({
  key: `k-${name}`,
  name,
  outcome,
  ...(persona === undefined ? {} : { persona }),
  at: "2026-01-01T12:00:00.000Z",
  final: true,
});
const lineOf = (over: Partial<UnitLine>): UnitLine => ({
  unitId: "u1",
  name: "client-ip",
  waitsFor: [],
  steps: [],
  ...over,
});

describe("outcomeLabel", () => {
  test("a phase shows its outcome", () => {
    for (const outcome of ["current", "done", "returned", "stopped"] as const) {
      expect(outcomeLabel(rowOf({ outcome }))).toBe(outcome);
    }
  });

  test("a request shows its state, once", () => {
    expect(outcomeLabel(rowOf({ kind: "request", outcome: "current" }))).toBe("open");
    expect(outcomeLabel(rowOf({ kind: "request", outcome: "done" }))).toBe("answered");
    expect(
      outcomeLabel(rowOf({ kind: "request", outcome: "stopped", note: "Withdrawn" })),
    ).toBeUndefined();
  });

  test("a review runs until its note gives the result", () => {
    expect(outcomeLabel(rowOf({ kind: "review", outcome: "current" }))).toBe("running");
    expect(outcomeLabel(rowOf({ kind: "review", outcome: "done", note: "Clean" }))).toBeUndefined();
  });

  test("an event has no outcome", () => {
    expect(outcomeLabel(rowOf({ kind: "event" }))).toBeUndefined();
  });
});

test("each outcome has its own mark", () => {
  const outcomes = [undefined, "current", "done", "returned", "stopped"] as const;
  const marks = outcomes.map((o) => rowMark(o));
  expect(new Set(marks).size).toBe(marks.length);
  expect(rowMark("green")).toBe(rowMark("done"));
  expect(rowMark("running")).toBe(rowMark("current"));
});

describe("mayHoldChips", () => {
  test("requests and the notes the user left on a Shaping", () => {
    expect(mayHoldChips(rowOf({ kind: "request" }))).toBe(true);
    expect(mayHoldChips(rowOf({ kind: "shaping", actor: "you" }))).toBe(true);
  });

  test("agent text and recorded reasons are plain", () => {
    expect(mayHoldChips(rowOf({ kind: "shaping", actor: "agent" }))).toBe(false);
    expect(mayHoldChips(rowOf({ kind: "phase", actor: "you" }))).toBe(false);
    expect(mayHoldChips(rowOf({ kind: "review" }))).toBe(false);
  });
});

describe("unit lines", () => {
  test("a unit shows its steps in order and the latest outcome", () => {
    const steps = [stepOf("implement", "red"), stepOf("retry", "green"), stepOf("review", "clean")];
    expect(unitLineView(lineOf({ steps }))).toEqual({
      steps: "implement → retry → review",
      state: "clean",
      outcome: "clean",
    });
  });

  test("Blocked unit is listed", () => {
    const view = unitLineView(lineOf({ status: "blocked", waitsFor: ["api", "db"] }));
    expect(view).toEqual({ steps: "", state: "blocked · waits for api, db" });
  });

  test("a status equal to the latest outcome shows once", () => {
    const steps = [stepOf("implement", "running")];
    expect(unitLineView(lineOf({ status: "running", steps })).state).toBe("running");
    expect(unitLineView(lineOf({ status: "dropped", steps })).state).toBe("running · dropped");
  });

  test("Two personas review a unit", () => {
    expect(unitStepTitle(stepOf("review", "clean", "security"))).toBe("review · security");
    expect(unitStepTitle(stepOf("re-review", "clean", "ui"))).toBe("re-review · ui");
    expect(unitStepTitle(stepOf("fix", "green"))).toBe("fix");
  });

  test("the lines of one unit under two build rows expand apart", () => {
    expect(unitLineKey("s3", "u1")).not.toBe(unitLineKey("s6", "u1"));
  });
});
