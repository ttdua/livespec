import { expect, test } from "bun:test";
import { effortScore, isRanked } from "../../src/domain/effort-score.ts";

const ALL = ["low", "medium", "high", "xhigh"] as const;

test("all four levels", () => {
  expect(effortScore({ low: 0.1, medium: 0.2, high: 0.5, xhigh: 0.2 }, ALL)).toBe(1.8);
});

test("three offered levels", () => {
  expect(effortScore({ low: 0.1, high: 0.5, xhigh: 0.4 }, ["low", "high", "xhigh"])).toBe(2.2);
});

test("sum 0.8 is scaled first", () => {
  expect(effortScore({ low: 0.08, medium: 0.16, high: 0.4, xhigh: 0.16 }, ALL)).toBe(1.8);
});

test("undefined probabilities give undefined", () => {
  expect(effortScore(undefined, ALL)).toBeUndefined();
});

test("all zero gives undefined", () => {
  expect(effortScore({ low: 0, medium: 0, high: 0, xhigh: 0 }, ALL)).toBeUndefined();
});

test("max is ignored", () => {
  expect(effortScore({ high: 1, max: 5 }, ["high", "max"])).toBe(2);
});

test("prototype keys are not levels", () => {
  expect(isRanked("toString")).toBe(false);
  expect(isRanked("constructor")).toBe(false);
  expect(isRanked("high")).toBe(true);
  expect(isRanked("max")).toBe(false);
});
