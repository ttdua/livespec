import { expect, test } from "bun:test";
import type { Effort } from "@livespec/contracts";
import { effortLevel } from "./effort-level.ts";
import { EFFORT_SEED, type EffortParameters } from "./effort-params.ts";

const params: EffortParameters = EFFORT_SEED[1]!;
const ALL: readonly Effort[] = ["low", "medium", "high", "xhigh"];

const level = (
  score: number | undefined,
  over: {
    current?: Effort;
    offered?: readonly Effort[];
    params?: EffortParameters;
    answered?: Effort;
  } = {},
) =>
  effortLevel({
    score,
    answered: over.answered ?? "high",
    params: over.params ?? params,
    offered: over.offered ?? ALL,
    current: over.current ?? "low",
  });

test("scores map to bands", () => {
  expect(level(0.5).level).toBe("low");
  expect(level(1.2).level).toBe("medium");
  expect(level(1.8).level).toBe("high");
  expect(level(2.5).level).toBe("xhigh");
});

test("a score at the cut belongs to the lower band", () => {
  expect(level(0.98).level).toBe("low");
});

test("lowering inside the margin keeps the current level", () => {
  expect(level(1.41, { current: "high" })).toEqual({ level: "high", score: 1.41 });
});

test("lowering past the margin lowers", () => {
  expect(level(1.3, { current: "high" })).toEqual({ level: "medium", score: 1.3 });
});

test("raising is not gated", () => {
  expect(level(1.44, { current: "low" }).level).toBe("high");
});

test("edited highMax is used", () => {
  expect(level(2.0, { params: { ...params, highMax: 1.9 } }).level).toBe("xhigh");
});

test("no score returns the answered level without a score", () => {
  expect(level(undefined, { answered: "medium" })).toEqual({ level: "medium" });
});

test("unoffered medium maps to low (lower on a tie)", () => {
  expect(level(1.2, { offered: ["low", "high", "xhigh"] }).level).toBe("low");
});

test("unoffered level is replaced before the lowering check", () => {
  // medium -> low, current high, score 1.2 > 0.98 - 0.1: current kept
  expect(level(1.2, { offered: ["low", "high", "xhigh"], current: "high" }).level).toBe("high");
});

test("max current is compared as xhigh", () => {
  expect(level(1.8, { current: "max" }).level).toBe("high");
  expect(level(2.0, { current: "max" }).level).toBe("max");
  expect(level(1.2, { current: "max" }).level).toBe("medium");
});

test("a current level not offered is compared as xhigh", () => {
  expect(level(1.8, { current: "medium", offered: ["low", "high", "xhigh"] }).level).toBe("high");
});
