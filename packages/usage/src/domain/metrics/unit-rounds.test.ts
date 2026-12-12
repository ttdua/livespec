import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { at, attemptFact, costByInput, rec, unit } from "../../test-support/metrics-fixtures.ts";
import { unitMetrics } from "./unit-rounds.ts";

const U1 = unit("u1");
const U2 = unit("u2");
const run = (
  records: Parameters<typeof unitMetrics>[0]["records"],
  attempts: Parameters<typeof unitMetrics>[0]["attempts"],
  unitAttempts = attempts,
) => unitMetrics({ records, attempts, unitAttempts, costOf: costByInput });

describe("first attempt green rate and rounds", () => {
  const attempts = [
    attemptFact({ unitId: U1, round: 1, outcome: "green", at: at(10) }),
    attemptFact({ unitId: U2, round: 1, outcome: "red", at: at(10) }),
    attemptFact({ unitId: U2, round: 2, outcome: "green", at: at(20) }),
  ];

  test("rate 0.5 and rounds 1.5", () => {
    const m = run([], attempts);
    expect(m.firstAttemptGreenRate).toBe(0.5);
    expect(m.roundsPerUnit).toBe(1.5);
  });

  test("no attempts → no rates", () => {
    const m = run([], []);
    expect(m.firstAttemptGreenRate).toBeUndefined();
    expect(m.roundsPerUnit).toBeUndefined();
  });

  test("rates per builder model; reviewers do not build", () => {
    const records = [
      rec({ unitId: U1, role: "implementer", modelId: "m/M1", tier: "broad", at: at(1) }),
      rec({ unitId: U1, role: "reviewer", modelId: "m/M3", at: at(2) }),
      rec({ unitId: U2, role: "implementer", modelId: "m/M2", tier: "deep", at: at(1) }),
    ];
    const byBuilder = run(records, attempts.slice(0, 2)).byBuilder;
    expect(byBuilder).toEqual([
      { modelId: "m/M1", tier: "broad", firstAttemptGreenRate: 1, roundsPerUnit: 1 },
      { modelId: "m/M2", tier: "deep", firstAttemptGreenRate: 0, roundsPerUnit: 1 },
    ]);
  });

  test("the same model at two tiers gives two rows, independent of input order", () => {
    const a = rec({ unitId: U1, role: "implementer", modelId: "m/M1", tier: "broad", at: at(1) });
    const b = rec({ unitId: U2, role: "implementer", modelId: "m/M1", tier: "deep", at: at(1) });
    const expected = [
      { modelId: "m/M1", tier: "broad", firstAttemptGreenRate: 1, roundsPerUnit: 1 },
      { modelId: "m/M1", tier: "deep", firstAttemptGreenRate: 0, roundsPerUnit: 1 },
    ];
    const sort = (x: readonly { tier: string | null }[]) =>
      [...x].toSorted((p, q) => String(p.tier).localeCompare(String(q.tier)));
    expect(sort(run([a, b], attempts.slice(0, 2)).byBuilder)).toEqual(expected);
    expect(sort(run([b, a], attempts.slice(0, 2)).byBuilder)).toEqual(expected);
  });

  test("a round without builder counts under no model", () => {
    const byBuilder = run([], attempts.slice(0, 1)).byBuilder;
    expect(byBuilder).toEqual([
      { modelId: null, tier: null, firstAttemptGreenRate: 1, roundsPerUnit: 1 },
    ]);
  });

  test("builder is the first record by instant then id", () => {
    const records = [
      rec({ unitId: U1, role: "main", modelId: "m/late", at: at(5) }),
      rec({ unitId: U1, role: "implementer", modelId: "m/early", at: at(2) }),
    ];
    const byBuilder = run(records, attempts.slice(0, 1)).byBuilder;
    expect(byBuilder.map((b) => b.modelId)).toEqual(["m/early"]);
  });

  test("equal instants fall back to the id", () => {
    const id = (raw: string) => idOf("usage-record", raw);
    const a = rec({ id: id("ur-a"), unitId: U1, role: "implementer", modelId: "m/a", at: at(2) });
    const b = rec({ id: id("ur-b"), unitId: U1, role: "implementer", modelId: "m/b", at: at(2) });
    const byBuilder = run([b, a], attempts.slice(0, 1)).byBuilder;
    expect(byBuilder.map((x) => x.modelId)).toEqual(["m/a"]);
  });
});

describe("cost per unit and round", () => {
  test("cost per unit sums records", () => {
    const m = run(
      [rec({ unitId: U1, cost: 1 }), rec({ unitId: U1, cost: 2 }), rec({ cost: 9 })],
      [],
    );
    expect(m.costPerUnit).toEqual([{ unitId: U1, cost: { status: "priced", nanoUsd: 3 } }]);
  });

  test("fix rounds: before, at, after round 1 finish", () => {
    const attempts = [
      attemptFact({ unitId: U2, round: 1, outcome: "red", at: at(10) }),
      attemptFact({ unitId: U2, round: 2, outcome: "green", at: at(30) }),
    ];
    const records = [
      rec({ unitId: U2, at: at(5), cost: 1 }),
      rec({ unitId: U2, at: at(10), cost: 2 }),
      rec({ unitId: U2, at: at(20), cost: 4 }),
      rec({ unitId: U2, at: at(40), cost: 8 }),
    ];
    expect(run(records, attempts).costPerRound).toEqual([
      { unitId: U2, round: 1, cost: { status: "priced", nanoUsd: 3 } },
      { unitId: U2, round: 2, cost: { status: "priced", nanoUsd: 4 } },
      { unitId: U2, round: "after-last-attempt", cost: { status: "priced", nanoUsd: 8 } },
    ]);
  });

  test("attribution uses unit attempts before the window; rates use window attempts", () => {
    const before = attemptFact({ unitId: U1, round: 1, outcome: "red", at: at(-50) });
    const inWindow = attemptFact({ unitId: U1, round: 2, outcome: "green", at: at(10) });
    const m = run([rec({ unitId: U1, at: at(0), cost: 5 })], [inWindow], [before, inWindow]);
    expect(m.costPerRound).toEqual([
      { unitId: U1, round: 2, cost: { status: "priced", nanoUsd: 5 } },
    ]);
    expect(m.roundsPerUnit).toBe(2);
    expect(m.firstAttemptGreenRate).toBeUndefined();
  });

  test("a unit with a window attempt and no window record is counted", () => {
    const m = run([], [attemptFact({ unitId: U1, round: 1, at: at(1) })]);
    expect(m.roundsPerUnit).toBe(1);
  });
});
