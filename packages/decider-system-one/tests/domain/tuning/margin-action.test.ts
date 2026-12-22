import { expect, test } from "bun:test";
import type { Effort } from "@livespec/contracts";
import { milestoneRecord } from "../../testing/tuning-records.ts";
import { instantOf, modeInput, stepInput } from "../../testing/tuning-windows.ts";
import { planMargin, planMarginCheck } from "../../../src/domain/tuning/margin-action.ts";
import type { TuningHistoryEntry, TuningState } from "../../../src/domain/tuning/types.ts";

/** 122 milestone decisions in one session; the first 19 alternate, so 17 of 120 triples flip. */
function flippy(from = 0, count = 122) {
  return Array.from({ length: count }, (_, k) => {
    const level: Effort = k < 19 ? (k % 2 === 0 ? "low" : "high") : "medium";
    return milestoneRecord({ sessionId: "x", level, at: instantOf(from + k) });
  });
}
const calm = (from: number, count: number) =>
  Array.from({ length: count }, (_, k) =>
    milestoneRecord({ sessionId: "x", level: "medium", at: instantOf(from + k) }),
  );

const state = (rest: Partial<TuningState> = {}): TuningState => ({
  parameter: "lower-margin",
  mode: "standard",
  ...rest,
});
const plan = (decisions = flippy(), states: readonly TuningState[] = [], modeEdit = {}) =>
  planMargin({ ...modeInput("standard", decisions), ...modeEdit }, stepInput([], { states }));

test("Flip-flops raise the margin 0.1 to 0.15", () => {
  const { change } = plan();
  expect(change).toMatchObject({
    parameter: "lower-margin",
    to: { lowerMargin: 0.15 },
    cause: "tune",
  });
  expect(change?.metrics.flipFlopShare).toBeGreaterThan(10);
});

test("Margin cap", () => {
  const base = modeInput("standard", flippy());
  const capped = { effort: { ...base.effort, lowerMargin: 0.3 } };
  expect(plan(flippy(), [], capped).change).toBeUndefined();
});

test("no rise below minWindow decisions", () => {
  expect(plan(flippy(0, 90)).change).toBeUndefined();
});

test("the cooldown is counted in milestone decisions", () => {
  // the change was made 40 milestone decisions before the last one
  const held = plan(flippy(), [state({ lastChangeAt: instantOf(81) })]);
  expect(held.change).toBeUndefined();
  const free = plan(flippy(), [state({ lastChangeAt: instantOf(20) })]);
  expect(free.change).toBeDefined();
});

test("policy decisions count toward the margin cooldown", () => {
  // after the rise: 60 answered trigger decisions and 40 single-offered-level ones, cooldown 100
  const policy = Array.from({ length: 40 }, (_, k) =>
    milestoneRecord({
      sessionId: "x",
      entry: "rules",
      answer: "medium",
      at: instantOf(122 + k),
    }),
  );
  const decisions = [...flippy(), ...policy];
  const free = plan(decisions, [state({ lastChangeAt: instantOf(61) })]);
  expect(free.change).toBeDefined();
  // one decision fewer after the rise: the cooldown still holds
  expect(plan(decisions, [state({ lastChangeAt: instantOf(62) })]).change).toBeUndefined();
});

test("an effort target edit does not lift the margin cooldown", () => {
  const base = modeInput("standard", flippy());
  const edited = {
    targets: { ...base.targets, effort: { ...base.targets.effort, setAt: instantOf(100) } },
  };
  expect(plan(flippy(), [state({ lastChangeAt: instantOf(81) })], edited).change).toBeUndefined();
});

test("a rejected margin value is skipped", () => {
  expect(plan(flippy(), [state({ rejectedMargin: 0.15 })]).change).toBeUndefined();
});

test("no rise while a rise awaits its check", () => {
  const awaitingCheck = { entryId: "h1", at: instantOf(0) };
  expect(plan(flippy(), [state({ awaitingCheck })]).change).toBeUndefined();
});

const rise: TuningHistoryEntry = {
  id: "h1",
  parameter: "lower-margin",
  mode: "standard",
  cause: "tune",
  applied: true,
  from: { lowerMargin: 0.1 },
  to: { lowerMargin: 0.15 },
  at: instantOf(-1),
  metrics: { flipFlopShare: 14 },
  line: "",
};

test("No improvement reverts; a lower share keeps", () => {
  const check = (decisions: ReturnType<typeof flippy>, margin = 0.15) => {
    const base = modeInput("standard", decisions);
    return planMarginCheck(
      { ...base, effort: { ...base.effort, lowerMargin: margin } },
      rise,
      stepInput([]),
    ).verdict;
  };
  expect(check(flippy(0, 122))).toBe("revert");
  expect(check(calm(0, 110))).toBe("keep");
  expect(check(calm(0, 50))).toBe("wait");
});

test("a margin changed since the rise is skipped, not reverted", () => {
  const base = modeInput("standard", flippy(0, 122));
  const edited = { ...base, effort: { ...base.effort, lowerMargin: 0.2 } };
  expect(planMarginCheck(edited, rise, stepInput([])).verdict).toBe("skip");
});
