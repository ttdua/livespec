import { describe, expect, test } from "bun:test";
import { blendedCost, offeredEfforts } from "../../src/domain/offer.ts";

describe("offeredEfforts", () => {
  test("keeps effort names in effort order and drops other levels", () => {
    expect(offeredEfforts(["off", "minimal", "high", "low", "xhigh"])).toEqual([
      "low",
      "high",
      "xhigh",
    ]);
  });
});

describe("blendedCost", () => {
  test("is (3 x input + output) / 4", () => {
    expect(blendedCost({ input: 3, output: 15 })).toBe(6);
  });

  test("is undefined when output is missing", () => {
    expect(blendedCost({ input: 3 })).toBeUndefined();
  });
});
