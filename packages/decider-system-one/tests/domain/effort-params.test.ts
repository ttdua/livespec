import { expect, test } from "bun:test";
import {
  EFFORT_SEED,
  validateParameters,
  type EffortParameters,
} from "../../src/domain/effort-params.ts";
import { defined } from "../testing/defined.ts";

const base: EffortParameters = defined(EFFORT_SEED[0]);
const code = (p: EffortParameters) => {
  const r = validateParameters(p);
  return r.ok ? "ok" : r.error.code;
};

test("seed passes and covers the three modes", () => {
  expect(EFFORT_SEED.map((p) => p.mode)).toEqual(["budget", "standard", "premium"]);
  for (const p of EFFORT_SEED) {
    expect(code(p)).toBe("ok");
    expect([p.lowMax, p.mediumMax, p.highMax, p.lowerMargin]).toEqual([0.38, 0.98, 1.83, 0.1]);
  }
});

test("cuts out of order are invalid", () => {
  expect(code({ ...base, lowMax: 1.5 })).toBe("invalid-parameters");
  expect(code({ ...base, mediumMax: 0.38 })).toBe("invalid-parameters");
});

test("margin outside 0..1 is invalid", () => {
  expect(code({ ...base, lowerMargin: 1.5 })).toBe("invalid-parameters");
  expect(code({ ...base, lowerMargin: -0.1 })).toBe("invalid-parameters");
});

test("cuts outside 0..3 are invalid", () => {
  expect(code({ ...base, highMax: 3.5 })).toBe("invalid-parameters");
  expect(code({ ...base, lowMax: -1 })).toBe("invalid-parameters");
});

test("non-finite values are invalid", () => {
  expect(code({ ...base, lowMax: Number.NaN })).toBe("invalid-parameters");
  expect(code({ ...base, highMax: Number.POSITIVE_INFINITY })).toBe("invalid-parameters");
  expect(code({ ...base, lowerMargin: Number.NaN })).toBe("invalid-parameters");
});
