import { expect, test } from "bun:test";
import type {
  QualityReport,
  TuningHistoryEntry,
  TuningState,
} from "../../../src/domain/tuning/types.ts";
import { milestoneRecord, sessionRecord } from "../../testing/tuning-records.ts";
import {
  BASIC_HEAVY,
  HIGH_HEAVY,
  LOW_HEAVY,
  instantOf,
  modeInput,
  ramp,
  stepInput,
} from "../../testing/tuning-windows.ts";
import { planCutSet } from "../../../src/domain/tuning/candidate.ts";
import { RUBRIC_VERSION } from "../../../src/domain/rubric.ts";
import { POLICY_SEED } from "../../../src/domain/tuning/policy.ts";
import { planStep } from "../../../src/domain/tuning/step.ts";

/** Effort mix 18/30/36/16 (distance 8) against 10/30/40/20. */
const EFFORT_8 = [
  ...ramp(0, 0.02, 18),
  ...ramp(0.4, 0.01, 30),
  ...ramp(1, 0.02, 36),
  ...ramp(1.9, 0.05, 16),
];
/** Tier mix 32/41/27 (distance 12) against 20/53/26. */
const TIER_12 = [...ramp(0.5, 0.01, 32), ...ramp(1.1, 0.01, 41), ...ramp(1.7, 0.01, 27)];

const sessions = (
  mode: "budget" | "standard" | "premium",
  effort: readonly number[],
  tier: readonly number[],
) =>
  Array.from({ length: Math.max(effort.length, tier.length) }, (_, k) =>
    sessionRecord({
      mode,
      at: instantOf(k),
      ...(effort[k] === undefined ? {} : { effortScore: effort[k] }),
      ...(tier[k] === undefined ? {} : { tierScore: tier[k] }),
    }),
  );

const pendingState = (
  parameter: TuningState["parameter"],
  mode: TuningState["mode"],
): TuningState => ({ parameter, mode, pending: { at: instantOf(-1) } });

const goodQuality: QualityReport = {
  byEffort: ["low", "medium", "high", "xhigh"].map((key) => ({
    key: key as "low",
    units: 30,
    firstAttemptGreenRate: 0.8,
    roundsPerUnit: 1.2,
  })),
  byTier: [],
  stuckCount: 0,
  cacheLossesByModel: [],
};

test("Effort and tier are counted separately", () => {
  const records = sessions(
    "standard",
    EFFORT_8.slice(0, 40),
    TIER_12.concat(ramp(1, 0.01, 50)).slice(0, 150),
  );
  const plan = planStep(stepInput([modeInput("standard", records)]));
  expect(plan.change).toMatchObject({ parameter: "tier-cuts", mode: "standard" });
});

test("One change per step", () => {
  const standard = modeInput("standard", sessions("standard", EFFORT_8, TIER_12));
  const budget = modeInput("budget", sessions("budget", HIGH_HEAVY, []));
  const plan = planStep(stepInput([budget, standard]));
  expect(plan.change).toMatchObject({ parameter: "tier-cuts", mode: "standard" });
  expect(plan.change?.metrics.distance).toBe(12);
  expect(plan.records).toMatchObject([
    { kind: "pending", parameter: "effort-cuts", mode: "budget" },
  ]);
});

test("tied set does not starve others", () => {
  const tied = modeInput(
    "budget",
    sessions(
      "budget",
      Array.from({ length: 120 }, () => 1.1),
      [],
    ),
  );
  const standard = modeInput("standard", sessions("standard", [], BASIC_HEAVY));
  const plan = planStep(stepInput([tied, standard]));
  expect(plan.records).toMatchObject([{ kind: "refused", mode: "budget" }]);
  expect(plan.change).toMatchObject({ parameter: "tier-cuts", mode: "standard" });
});

test("a refused set with the same key is not recorded again", () => {
  const tied = modeInput(
    "budget",
    sessions(
      "budget",
      Array.from({ length: 120 }, () => 1.1),
      [],
    ),
  );
  const first = planStep(stepInput([tied]));
  const key = first.records[0]?.key;
  const state: TuningState = {
    parameter: "effort-cuts",
    mode: "budget",
    ...(key === undefined ? {} : { lastRefused: key }),
  };
  expect(planStep(stepInput([tied], { states: [state] })).records).toEqual([]);
});

test("Failing quality read blocks only lowering", () => {
  const budget = modeInput("budget", sessions("budget", HIGH_HEAVY, []));
  const standard = modeInput("standard", sessions("standard", [], BASIC_HEAVY));
  const input = stepInput([budget, standard], {
    states: [pendingState("effort-cuts", "budget")],
    qualityFailed: true,
  });
  const plan = planStep(input);
  expect(plan.change).toMatchObject({ parameter: "tier-cuts", mode: "standard" });
  expect(plan.needQuality).toBe(false);
  expect(plan.records).toMatchObject([
    {
      kind: "pending",
      parameter: "effort-cuts",
      mode: "budget",
      reason: "quality unavailable",
      at: input.now,
    },
  ]);
});

test("due lowering without quality needs it and changes nothing", () => {
  const budget = modeInput("budget", sessions("budget", HIGH_HEAVY, []));
  const plan = planStep(stepInput([budget], { states: [pendingState("effort-cuts", "budget")] }));
  expect(plan.needQuality).toBe(true);
  expect(plan.change).toBeUndefined();
});

test("a due lowering is applied once the guard holds, and blocked otherwise", () => {
  const budget = modeInput("budget", sessions("budget", HIGH_HEAVY, []));
  const states = [pendingState("effort-cuts", "budget")];
  const held = planStep(
    stepInput([budget], { states, quality: { guard: goodQuality, revert: {} } }),
  );
  expect(held.change).toMatchObject({ parameter: "effort-cuts", cause: "tune" });
  const poor: QualityReport = {
    ...goodQuality,
    byEffort: goodQuality.byEffort.map((g) => ({ ...g, units: 3 })),
  };
  const blocked = planStep(stepInput([budget], { states, quality: { guard: poor, revert: {} } }));
  expect(blocked.change).toBeUndefined();
  expect(blocked.records).toMatchObject([{ kind: "pending", reason: "too few units" }]);
});

test("Only stored parameters change", () => {
  const standard = modeInput("standard", sessions("standard", EFFORT_8, []));
  const to = planStep(stepInput([standard])).change?.to;
  expect(Object.keys(to ?? {}).toSorted()).toEqual(["highMax", "lowMax", "mediumMax"]);
});

const awaitingEntry: TuningHistoryEntry = {
  id: "h1",
  parameter: "effort-cuts",
  mode: "standard",
  cause: "tune",
  applied: true,
  from: { lowMax: 0.4, mediumMax: 1, highMax: 1.9 },
  to: { lowMax: 0.38, mediumMax: 0.98, highMax: 1.83 },
  at: instantOf(-1),
  metrics: {
    guard: {
      pairs: [
        {
          lower: "medium",
          higher: "high",
          lowerGreen: 0.8,
          higherGreen: 0.84,
          lowerRounds: 1.2,
          higherRounds: 1.2,
          lowerUnits: 30,
          higherUnits: 30,
        },
      ],
    },
  },
  line: "",
};

test("revert first", () => {
  const records = sessions("standard", EFFORT_8, TIER_12);
  const worse: QualityReport = {
    ...goodQuality,
    byEffort: goodQuality.byEffort.map((g) => ({ ...g, firstAttemptGreenRate: 0.6 })),
  };
  const state: TuningState = {
    parameter: "effort-cuts",
    mode: "standard",
    awaitingCheck: { entryId: "h1", at: awaitingEntry.at },
  };
  const plan = planStep(
    stepInput([modeInput("standard", records)], {
      states: [state],
      awaiting: [awaitingEntry],
      quality: { revert: { h1: worse } },
    }),
  );
  expect(plan.change).toMatchObject({ cause: "revert", revertsId: "h1", to: awaitingEntry.from });
  expect(plan.records).toMatchObject([{ kind: "checked", key: "h1" }]);
});

test("a due revert check without quality asks for it", () => {
  const state: TuningState = {
    parameter: "effort-cuts",
    mode: "standard",
    awaitingCheck: { entryId: "h1", at: awaitingEntry.at },
  };
  const plan = planStep(
    stepInput([modeInput("standard", sessions("standard", EFFORT_8, []))], {
      states: [state],
      awaiting: [awaitingEntry],
    }),
  );
  expect(plan.needQuality).toBe(true);
});

test("a margin change is planned when nothing else is", () => {
  const flip = Array.from({ length: 122 }, (_, k) =>
    milestoneRecord({
      sessionId: "x",
      level: k < 19 ? (k % 2 === 0 ? "low" : "high") : "medium",
      at: instantOf(k),
    }),
  );
  const plan = planStep(stepInput([modeInput("standard", flip)]));
  expect(plan.change).toMatchObject({ parameter: "lower-margin", to: { lowerMargin: 0.15 } });
});

test("a margin check reverts a rise that did not help", () => {
  const flip = Array.from({ length: 122 }, (_, k) =>
    milestoneRecord({
      sessionId: "x",
      level: k < 19 ? (k % 2 === 0 ? "low" : "high") : "medium",
      at: instantOf(k),
    }),
  );
  const entry: TuningHistoryEntry = {
    ...awaitingEntry,
    id: "m1",
    parameter: "lower-margin",
    from: { lowerMargin: 0.1 },
    to: { lowerMargin: 0.15 },
    at: instantOf(-1),
    metrics: { flipFlopShare: 14 },
  };
  const base = modeInput("standard", flip);
  const mode = { ...base, effort: { ...base.effort, lowerMargin: 0.15 } };
  const state: TuningState = {
    parameter: "lower-margin",
    mode: "standard",
    awaitingCheck: { entryId: "m1", at: entry.at },
  };
  const plan = planStep(stepInput([mode], { states: [state], awaiting: [entry] }));
  expect(plan.change).toMatchObject({
    parameter: "lower-margin",
    cause: "revert",
    revertsId: "m1",
    to: { lowerMargin: 0.1 },
  });
  expect(plan.needQuality).toBe(false);
});

test("effort before tier on a tie of distance", () => {
  const mode = modeInput("standard", sessions("standard", LOW_HEAVY, TIER_12));
  const effort = planCutSet(mode, "effort", stepInput([]));
  const tier = planCutSet(mode, "tier", stepInput([]));
  expect(
    effort.kind === "raise" && tier.kind === "raise" && effort.distance === tier.distance,
  ).toBe(true);
  expect(planStep(stepInput([mode])).change?.parameter).toBe("effort-cuts");
});

test("a tier revert reads byTier and no raised share", () => {
  const tierEntry: TuningHistoryEntry = {
    ...awaitingEntry,
    id: "t1",
    parameter: "tier-cuts",
    from: { broadMax: 1.7 },
    to: { basicMax: 1.045, broadMax: 1.636, frontierMin: 2.055 },
    metrics: {
      guard: {
        pairs: [
          {
            lower: "broad",
            higher: "deep",
            lowerGreen: 0.8,
            higherGreen: 0.84,
            lowerRounds: 1.2,
            higherRounds: 1.2,
            lowerUnits: 30,
            higherUnits: 30,
          },
        ],
      },
    },
  };
  const state: TuningState = {
    parameter: "tier-cuts",
    mode: "standard",
    awaitingCheck: { entryId: "t1", at: tierEntry.at },
  };
  const byTier = (green: number): QualityReport => ({
    ...goodQuality,
    byTier: [{ key: "broad", units: 30, firstAttemptGreenRate: green, roundsPerUnit: 1.2 }],
  });
  const run = (green: number) =>
    planStep(
      stepInput([modeInput("standard", sessions("standard", [], ramp(0.5, 0.01, 150)))], {
        states: [state],
        awaiting: [tierEntry],
        quality: { revert: { t1: byTier(green) } },
      }),
    );
  expect(run(0.6).change).toMatchObject({
    parameter: "tier-cuts",
    cause: "revert",
    revertsId: "t1",
  });
  expect(run(0.79).change?.cause).not.toBe("revert");
});

test("no quality read is requested once a revert is chosen", () => {
  const budget = modeInput("budget", sessions("budget", HIGH_HEAVY, []));
  const worse: QualityReport = {
    ...goodQuality,
    byEffort: goodQuality.byEffort.map((g) => ({ ...g, firstAttemptGreenRate: 0.6 })),
  };
  const state: TuningState = {
    parameter: "effort-cuts",
    mode: "standard",
    awaitingCheck: { entryId: "h1", at: awaitingEntry.at },
  };
  const plan = planStep(
    stepInput([budget, modeInput("standard", sessions("standard", EFFORT_8, []))], {
      states: [state, pendingState("effort-cuts", "budget")],
      awaiting: [awaitingEntry],
      quality: { revert: { h1: worse } },
    }),
  );
  expect(plan.change?.cause).toBe("revert");
  expect(plan.needQuality).toBe(false);
});

/** `count` main-session pairs created low; the first `raised` are first decided high, the rest stay low. */
const raisedPairs = (count: number, rubricVersion: number | null, raised = count) =>
  Array.from({ length: count }, (_, k) => [
    sessionRecord({
      mode: "budget",
      role: "main",
      sessionId: `pair-${k}`,
      effortScore: 0.2,
      at: instantOf(1000 + k),
      rubricVersion,
    }),
    milestoneRecord({
      mode: "budget",
      sessionId: `pair-${k}`,
      score: k < raised ? 1.4 : 0.2,
      at: instantOf(2000 + k),
      rubricVersion,
    }),
  ]).flat();

test("older rubric pairs do not count in the raise guard", () => {
  const records = [...sessions("budget", HIGH_HEAVY, []), ...raisedPairs(10, null)];
  const plan = planStep(
    stepInput([modeInput("budget", records)], {
      states: [pendingState("effort-cuts", "budget")],
      quality: { guard: goodQuality, revert: {} },
    }),
  );
  expect(plan.change).toMatchObject({ parameter: "effort-cuts", cause: "tune" });
});

test("current rubric pairs count in the raise guard", () => {
  // 10 current-version pairs, 4 raised: share 40 exceeds raisedMax 30.
  const records = [...sessions("budget", HIGH_HEAVY, []), ...raisedPairs(10, RUBRIC_VERSION, 4)];
  const plan = planStep(
    stepInput([modeInput("budget", records)], {
      policy: { ...POLICY_SEED, raisedMax: 30 },
      states: [pendingState("effort-cuts", "budget")],
      quality: { guard: goodQuality, revert: {} },
    }),
  );
  expect(plan.change).toBeUndefined();
  expect(plan.records).toMatchObject([{ kind: "pending" }]);
});

test("no current-version pairs cause no revert", () => {
  const records = [...sessions("standard", EFFORT_8, TIER_12)];
  const old = raisedPairs(10, null).map((r) => ({ ...r, mode: "standard" as const }));
  const state: TuningState = {
    parameter: "effort-cuts",
    mode: "standard",
    awaitingCheck: { entryId: "h1", at: awaitingEntry.at },
  };
  const plan = planStep(
    stepInput([modeInput("standard", [...records, ...old])], {
      states: [state],
      awaiting: [awaitingEntry],
      quality: { revert: { h1: goodQuality } },
    }),
  );
  expect(plan.change?.cause).not.toBe("revert");
  expect(plan.records).toMatchObject([{ kind: "checked", key: "h1", reason: "kept" }]);
});
