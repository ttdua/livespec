import { expect, test } from "bun:test";
import { InMemoryQualitySignals } from "../../fakes/quality-signals.ts";
import { guard } from "../../../src/domain/tuning/guard.ts";
import { POLICY_SEED } from "../../../src/domain/tuning/policy.ts";
import type { QualityGroup } from "../../../src/domain/tuning/types.ts";

const pair = [{ lower: "medium", higher: "high" }];
const group = (
  key: string,
  units: number,
  green?: number,
  rounds?: number,
): QualityGroup<string> => ({
  key,
  units,
  ...(green === undefined ? {} : { firstAttemptGreenRate: green }),
  ...(rounds === undefined ? {} : { roundsPerUnit: rounds }),
});

test("Lowering applied after the guard holds", () => {
  const r = guard(
    pair,
    [group("medium", 30, 0.8, 1.3), group("high", 30, 0.84, 1.2)],
    undefined,
    POLICY_SEED,
    "effort",
  );
  expect(r.holds).toBe(true);
  expect(r.snapshot.pairs[0]).toMatchObject({ lowerGreen: 0.8, higherGreen: 0.84, lowerUnits: 30 });
});

test("Quality blocks a lowering", () => {
  const r = guard(
    pair,
    [group("medium", 30, 0.65, 1.2), group("high", 30, 0.84, 1.2)],
    undefined,
    POLICY_SEED,
    "effort",
  );
  expect(r).toMatchObject({ holds: false, reason: "quality" });
});

test("Too few units blocks a lowering", () => {
  const r = guard(
    pair,
    [group("medium", 12, 0.8, 1.2), group("high", 30, 0.84, 1.2)],
    undefined,
    POLICY_SEED,
    "effort",
  );
  expect(r).toMatchObject({ holds: false, reason: "too few units" });
});

test("rounds above the gap block a lowering", () => {
  const r = guard(
    pair,
    [group("medium", 30, 0.84, 2), group("high", 30, 0.84, 1.2)],
    undefined,
    POLICY_SEED,
    "tier",
  );
  expect(r).toMatchObject({ holds: false, reason: "rounds" });
});

test("a raised share above 20 fails", () => {
  const groups = [group("medium", 30, 0.8, 1.2), group("high", 30, 0.84, 1.2)];
  expect(guard(pair, groups, 25, POLICY_SEED, "effort").holds).toBe(false);
  expect(guard(pair, groups, 25, POLICY_SEED, "tier").holds).toBe(true);
});

test("no pairs holds", () => {
  expect(guard([], [], undefined, POLICY_SEED, "effort").holds).toBe(true);
});

test("a missing rate fails", () => {
  const r = guard(
    pair,
    [group("medium", 30), group("high", 30, 0.84)],
    undefined,
    POLICY_SEED,
    "effort",
  );
  expect(r.holds).toBe(false);
});

test("a missing rounds figure fails", () => {
  const r = guard(
    pair,
    [group("medium", 30, 0.8), group("high", 30, 0.84, 1.2)],
    undefined,
    POLICY_SEED,
    "tier",
  );
  expect(r.holds).toBe(false);
});

test("the raised share applies only when a pair moves share down", () => {
  expect(guard([], [], 50, POLICY_SEED, "effort").holds).toBe(true);
});

test("Fake signals drive the guard", async () => {
  const signals = new InMemoryQualitySignals();
  signals.set({
    byEffort: [
      { key: "medium", units: 30, firstAttemptGreenRate: 0.8, roundsPerUnit: 1.2 },
      { key: "high", units: 30, firstAttemptGreenRate: 0.84, roundsPerUnit: 1.2 },
    ],
    byTier: [],
    stuckCount: 0,
    cacheLossesByModel: [],
  });
  const read = await signals.builderQuality({ from: new Date(0), to: new Date(1) });
  expect(read.ok).toBe(true);
  if (!read.ok) return;
  const r = guard(pair, read.value.byEffort, undefined, POLICY_SEED, "effort");
  expect(r.holds).toBe(true);
});
