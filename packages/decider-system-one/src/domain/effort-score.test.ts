import { expect, test } from "bun:test";
import { effortScore } from "./effort-score.ts";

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
  const probabilities = { high: 0.5, toString: 0.5, constructor: 0.5 };
  // The point of the test is off-type level names; no typed value can express them.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately invalid levels
  const offered = ["high", "toString", "constructor"] as never;
  expect(effortScore(probabilities, offered)).toBe(2);
});
