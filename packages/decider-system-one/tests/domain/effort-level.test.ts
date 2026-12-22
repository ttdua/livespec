import { expect, test } from "bun:test";
import type { Effort } from "@livespec/contracts";
import { effortLevel } from "../../src/domain/effort-level.ts";
import { EFFORT_SEED, type EffortParameters } from "../../src/domain/effort-params.ts";
import { defined } from "../testing/defined.ts";

const params: EffortParameters = defined(EFFORT_SEED[1]);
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
  expect(level(0.3).level).toBe("low");
  expect(level(0.7).level).toBe("medium");
  expect(level(1.5).level).toBe("high");
  expect(level(2.5).level).toBe("xhigh");
});

test("a score at the cut belongs to the lower band", () => {
  expect(level(0.38).level).toBe("low");
});

test("lowering inside the margin keeps the current level", () => {
  expect(level(0.95, { current: "high" })).toEqual({ level: "high", score: 0.95 });
});

test("lowering past the margin lowers", () => {
  expect(level(0.85, { current: "high" })).toEqual({ level: "medium", score: 0.85 });
});

test("raising is not gated", () => {
  expect(level(1.44, { current: "low" }).level).toBe("high");
});

test("edited highMax is used", () => {
  expect(level(2.0, { params: { ...params, highMax: 2.2 } }).level).toBe("high");
});

test("no score returns the answered level without a score", () => {
  expect(level(undefined, { answered: "medium" })).toEqual({ level: "medium" });
});

test("unoffered medium maps to low (lower on a tie)", () => {
  expect(level(0.7, { offered: ["low", "high", "xhigh"] }).level).toBe("low");
});

test("unoffered level is replaced before the lowering check", () => {
  // medium -> low, current high, score 0.7 > 0.38 - 0.1: current kept
  expect(level(0.7, { offered: ["low", "high", "xhigh"], current: "high" }).level).toBe("high");
});

test("max current is compared as xhigh", () => {
  expect(level(1.5, { current: "max" }).level).toBe("high");
  expect(level(1.8, { current: "max" }).level).toBe("max");
  expect(level(2.0, { current: "max" }).level).toBe("xhigh");
  expect(level(0.7, { current: "max" }).level).toBe("medium");
});

test("a current level not offered is compared as xhigh", () => {
  expect(level(1.5, { current: "medium", offered: ["low", "high", "xhigh"] }).level).toBe("high");
});

test("session decision has no margin", () => {
  const r = effortLevel({ score: 0.95, answered: "high", params, offered: ALL });
  expect(r).toEqual({ level: "medium", score: 0.95 });
});
