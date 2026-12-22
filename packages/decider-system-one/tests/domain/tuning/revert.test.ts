import { expect, test } from "bun:test";
import { POLICY_SEED } from "../../../src/domain/tuning/policy.ts";
import { marginRevertDue, revertDue } from "../../../src/domain/tuning/revert.ts";
import type { QualityGroup, TuningHistoryEntry } from "../../../src/domain/tuning/types.ts";

const to = { lowMax: 0.32, mediumMax: 0.9, highMax: 1.75 };
const entry: TuningHistoryEntry = {
  id: "h1",
  parameter: "effort-cuts",
  mode: "standard",
  cause: "tune",
  applied: true,
  from: { lowMax: 0.38, mediumMax: 0.98, highMax: 1.83 },
  to,
  at: new Date(0),
  metrics: {
    guard: {
      pairs: [
        {
          lower: "medium",
          higher: "high",
          lowerGreen: 0.8,
          higherGreen: 0.84,
          lowerRounds: 1.3,
          higherRounds: 1.2,
          lowerUnits: 30,
          higherUnits: 30,
        },
      ],
    },
  },
  line: "",
};
const medium = (units: number, green: number, rounds = 1.3): QualityGroup<string>[] => [
  { key: "medium", units, firstAttemptGreenRate: green, roundsPerUnit: rounds },
];

test("Worse quality reverts", () => {
  expect(revertDue(entry, to, medium(30, 0.66), undefined, POLICY_SEED)).toBe("revert");
});

test("Stable quality keeps the lowering", () => {
  expect(revertDue(entry, to, medium(30, 0.78), undefined, POLICY_SEED)).toBe("keep");
});

test("rounds rising reverts, a raised share above max reverts", () => {
  expect(revertDue(entry, to, medium(30, 0.8, 2), undefined, POLICY_SEED)).toBe("revert");
  expect(revertDue(entry, to, medium(30, 0.8), 30, POLICY_SEED)).toBe("revert");
});

test("too few units waits", () => {
  expect(revertDue(entry, to, medium(5, 0.5), undefined, POLICY_SEED)).toBe("wait");
});

test("revert skipped after owner edit", () => {
  const edited = { ...to, mediumMax: 1.1 };
  expect(revertDue(entry, edited, medium(30, 0.5), undefined, POLICY_SEED)).toBe("skip");
});

test("a margin entry compared only on lowerMargin", () => {
  const margin: TuningHistoryEntry = {
    ...entry,
    parameter: "lower-margin",
    from: { lowerMargin: 0.1 },
    to: { lowerMargin: 0.15 },
    metrics: { flipFlopShare: 14 },
  };
  expect(revertDue(margin, { lowerMargin: 0.15 }, [], undefined, POLICY_SEED)).toBe("keep");
  expect(revertDue(margin, { lowerMargin: 0.2 }, [], undefined, POLICY_SEED)).toBe("skip");
});

test("No improvement reverts", () => {
  const margin = { ...entry, metrics: { flipFlopShare: 14 } };
  expect(marginRevertDue(margin, 15, 100, POLICY_SEED)).toBe("revert");
  expect(marginRevertDue(margin, 9, 100, POLICY_SEED)).toBe("keep");
  expect(marginRevertDue(margin, 15, 50, POLICY_SEED)).toBe("wait");
});
