import { expect, test } from "bun:test";
import {
  TIER_SEED,
  validateTierParameters,
  type TierParameters,
} from "../../src/domain/tier-params.ts";

const code = (p: TierParameters) => {
  const r = validateTierParameters(p);
  return r.ok ? "ok" : r.error.code;
};

test("seed values per mode", () => {
  expect(TIER_SEED).toEqual([
    { mode: "budget", basicMax: 1.36, broadMax: 1.868 },
    { mode: "standard", basicMax: 1.045, broadMax: 1.636, frontierMin: 2.055 },
    { mode: "premium", broadMax: 1.36, frontierMin: 1.984 },
  ]);
  for (const p of TIER_SEED) expect(code(p)).toBe("ok");
});

test("basicMax above broadMax is invalid", () => {
  expect(code({ mode: "budget", basicMax: 1.5, broadMax: 1.2 })).toBe("invalid-parameters");
});

test("frontierMin not above broadMax is invalid", () => {
  expect(code({ mode: "standard", broadMax: 1.6, frontierMin: 1.5 })).toBe("invalid-parameters");
});

test("a cut of 3.5 or a non-finite cut is invalid", () => {
  expect(code({ mode: "standard", broadMax: 3.5 })).toBe("invalid-parameters");
  expect(code({ mode: "standard", broadMax: Number.NaN })).toBe("invalid-parameters");
  expect(code({ mode: "standard", broadMax: 1, frontierMin: Infinity })).toBe("invalid-parameters");
});

test("a missing broadMax is invalid at runtime", () => {
  expect(code({ mode: "standard" } as unknown as TierParameters)).toBe("invalid-parameters");
});
