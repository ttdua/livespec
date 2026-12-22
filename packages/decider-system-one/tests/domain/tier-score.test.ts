import { expect, test } from "bun:test";
import type { ModelTier } from "@livespec/contracts";
import { tierScore } from "../../src/domain/tier-score.ts";

const OFFERED: readonly ModelTier[] = ["basic", "broad", "deep"];

test("expected rank of the probabilities", () => {
  expect(tierScore({ basic: 0.2, broad: 0.5, deep: 0.3 }, OFFERED)).toBe(1.1);
  expect(tierScore({ basic: 0.1, broad: 0.2, deep: 0.5 }, OFFERED)).toBe(1.5);
});

test("all zero or all on unoffered keys has no score", () => {
  expect(tierScore({ basic: 0, broad: 0, deep: 0 }, OFFERED)).toBeUndefined();
  expect(tierScore({ frontier: 1 }, OFFERED)).toBeUndefined();
});

test("no probabilities has no score", () => {
  expect(tierScore(undefined, OFFERED)).toBeUndefined();
});
