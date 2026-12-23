import { expect, test } from "bun:test";
import { cooldownLeft } from "../../../src/domain/tuning/eligibility.ts";
import { POLICY_SEED } from "../../../src/domain/tuning/policy.ts";

const t = (n: number) => new Date(n * 1000);
const samples = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => t(from + i));
const state = { parameter: "effort-cuts", mode: "budget", lastChangeAt: t(0) } as const;

test("Cooldown holds", () => {
  expect(cooldownLeft(state, { setAt: t(-5) }, samples(1, 40), POLICY_SEED)).toBe(60);
});

test("Target edit lifts the cooldown", () => {
  expect(cooldownLeft(state, { setAt: t(30) }, samples(1, 40), POLICY_SEED)).toBe(0);
});

test("cooldown is over after enough samples; no change instant means none", () => {
  expect(cooldownLeft(state, undefined, samples(1, 100), POLICY_SEED)).toBe(0);
  expect(
    cooldownLeft({ parameter: "effort-cuts", mode: "budget" }, undefined, [], POLICY_SEED),
  ).toBe(0);
});
