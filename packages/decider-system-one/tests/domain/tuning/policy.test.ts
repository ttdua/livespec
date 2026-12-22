import { expect, test } from "bun:test";
import { POLICY_SEED, validatePolicy } from "../../../src/domain/tuning/policy.ts";

test("Seed policy", () => {
  expect(POLICY_SEED).toEqual({
    window: 500,
    minWindow: 100,
    cooldown: 100,
    band: 5,
    frontierBand: 1,
    anchor: 0.75,
    qualityGap: 10,
    roundsGap: 0.5,
    minUnits: 20,
    raisedMax: 20,
    flipFlopMax: 10,
    marginStep: 0.05,
    marginMax: 0.3,
  });
  expect(validatePolicy(POLICY_SEED).ok).toBe(true);
});

test("Policy refused: minWindow above window", () => {
  const r = validatePolicy({ ...POLICY_SEED, minWindow: 600 });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.code).toBe("invalid-policy");
});

test("non-positive and non-finite values are refused", () => {
  expect(validatePolicy({ ...POLICY_SEED, band: 0 }).ok).toBe(false);
  expect(validatePolicy({ ...POLICY_SEED, anchor: Number.NaN }).ok).toBe(false);
  expect(validatePolicy({ ...POLICY_SEED, marginMax: Infinity }).ok).toBe(false);
});

test("Policy set: band 3 is accepted", () => {
  expect(validatePolicy({ ...POLICY_SEED, band: 3 }).ok).toBe(true);
});

test("a missing or NaN field is refused", () => {
  const { cooldown: _cooldown, ...rest } = POLICY_SEED;
  const missing = validatePolicy(rest as unknown as typeof POLICY_SEED);
  expect(!missing.ok && missing.error.code).toBe("invalid-policy");
  const nan = validatePolicy({ ...POLICY_SEED, band: Number.NaN });
  expect(!nan.ok && nan.error.code).toBe("invalid-policy");
});
