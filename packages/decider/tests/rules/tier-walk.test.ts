import { describe, expect, test } from "bun:test";
import type { ModelTier } from "@livespec/contracts";
import { moveRule, reachableTier } from "../../src/rules/tier-walk.ts";

type Row = readonly [ModelTier, readonly ModelTier[], ModelTier | undefined, ModelTier | undefined];

/** Requested, present, result with `up`, result with `down`. */
const TABLE: readonly Row[] = [
  ["basic", ["broad", "deep"], "broad", "broad"],
  ["broad", ["basic", "deep"], "deep", "basic"],
  ["deep", ["basic", "broad"], "broad", "broad"],
  ["broad", ["broad", "deep"], "broad", "broad"],
  ["broad", ["frontier"], undefined, undefined],
  ["frontier", ["frontier", "deep"], "frontier", "frontier"],
  ["frontier", ["basic", "deep"], "deep", "deep"],
  ["basic", [], undefined, undefined],
];

describe("reachableTier", () => {
  test.each(TABLE)("%s among %j: up %s, down %s", (requested, present, up, down) => {
    expect(reachableTier(requested, new Set(present), "up")).toBe(up);
    expect(reachableTier(requested, new Set(present), "down")).toBe(down);
  });
});

test("moveRule names the direction of a move", () => {
  expect(moveRule("basic", "deep")).toBe("tier-up");
  expect(moveRule("deep", "basic")).toBe("tier-down");
  expect(moveRule("deep", "deep")).toBeUndefined();
});
