import { expect, test } from "bun:test";
import { EFFORT_SEED } from "../../../src/domain/effort-params.ts";
import { TIER_SEED } from "../../../src/domain/tier-params.ts";
import { defined } from "../../testing/defined.ts";
import { milestoneRecord, sessionRecord } from "../../testing/tuning-records.ts";
import {
  distance,
  effortMix,
  meanRank,
  noopShare,
  rulesFallbackShare,
  shiftedPairs,
  tierMix,
} from "../../../src/domain/tuning/mix.ts";
import { POLICY_SEED } from "../../../src/domain/tuning/policy.ts";

const params = defined(EFFORT_SEED[1]);
const effortAt = (score: number, count: number) =>
  Array.from({ length: count }, () => ({ score, sessionId: "s", segment: 0, at: new Date(0) }));
const TARGET = { low: 10, medium: 30, high: 40, xhigh: 20 };

test("In band, no change", () => {
  const samples = [
    ...effortAt(0.1, 12),
    ...effortAt(0.5, 28),
    ...effortAt(1.5, 41),
    ...effortAt(2.5, 19),
  ];
  const mix = effortMix(samples, params);
  expect(mix).toEqual({ low: 12, medium: 28, high: 41, xhigh: 19 });
  expect(distance(mix, TARGET, POLICY_SEED, "effort")).toBe(0);
});

test("Out of band", () => {
  const samples = [
    ...effortAt(0.1, 22),
    ...effortAt(0.5, 30),
    ...effortAt(1.5, 32),
    ...effortAt(2.5, 16),
  ];
  expect(distance(effortMix(samples, params), TARGET, POLICY_SEED, "effort")).toBe(12);
});

test("Frontier over its band", () => {
  const premium = defined(TIER_SEED[2]);
  const at = new Date(0);
  const offered = (score: number, count: number) =>
    Array.from({ length: count }, () => ({ score, frontierOffered: true, at }));
  const samples = [...offered(1, 190), ...offered(2.5, 10)];
  const { shares, frontierOffered } = tierMix(samples, premium);
  expect(frontierOffered).toBe(200);
  expect(shares.frontier).toBe(5);
  const target = { basic: 0, broad: 50, deep: 47, frontier: 3 };
  expect(distance(shares, target, POLICY_SEED, "tier")).toBeGreaterThan(0);
  expect(distance({ ...target, frontier: 4 }, target, POLICY_SEED, "tier")).toBe(0);
});

test("a frontier sample not offered frontier maps below it", () => {
  const sample = { score: 3, frontierOffered: false, at: new Date(0) };
  expect(tierMix([sample], defined(TIER_SEED[2])).shares.frontier).toBe(0);
});

test("shiftedPairs: share moves from medium to low", () => {
  const current = { low: 10, medium: 30, high: 40, xhigh: 20 };
  const next = { low: 20, medium: 20, high: 40, xhigh: 20 };
  expect(shiftedPairs(current, next, "effort")).toEqual([{ lower: "low", higher: "medium" }]);
  expect(shiftedPairs(next, current, "effort")).toEqual([]);
});

test("meanRank orders a mix", () => {
  expect(meanRank({ low: 100, medium: 0, high: 0, xhigh: 0 })).toBe(0);
  expect(meanRank({ low: 0, medium: 0, high: 0, xhigh: 100 })).toBe(3);
});

test("rules fallback and no-op shares", () => {
  const records = [
    sessionRecord({ entry: "rules" }),
    sessionRecord({}),
    milestoneRecord({ sessionId: "x", noop: true }),
    milestoneRecord({ sessionId: "x" }),
  ];
  expect(rulesFallbackShare(records)).toBe(25);
  expect(noopShare(records)).toBe(50);
});

test("a gap of exactly the band is in band", () => {
  const noisy = { low: 15 + 1e-12, medium: 25, high: 40, xhigh: 20 };
  expect(distance(noisy, TARGET, POLICY_SEED, "effort")).toBe(0);
  const target = { basic: 20, broad: 53, deep: 26, frontier: 1 };
  expect(distance({ ...target, frontier: 2 + 1e-12 }, target, POLICY_SEED, "tier")).toBe(0);
});

test("shares ignore records without a trigger", () => {
  const records = [
    milestoneRecord({ sessionId: "x", triggers: [] }),
    milestoneRecord({ sessionId: "x", entry: "rules" }),
    milestoneRecord({ sessionId: "x", noop: true }),
    milestoneRecord({ sessionId: "x" }),
  ];
  expect(rulesFallbackShare(records)).toBeCloseTo(100 / 3, 9);
  expect(noopShare(records)).toBeCloseTo(100 / 3, 9);
});

test("policy decisions count in no share", () => {
  const records = [
    milestoneRecord({ sessionId: "x", answer: "high" }),
    milestoneRecord({ sessionId: "x", answer: "high", noop: true }),
    milestoneRecord({ sessionId: "x", answer: "low", noop: true }),
    milestoneRecord({ sessionId: "x", entry: "rules" }),
    milestoneRecord({ sessionId: "x", entry: "rules", answer: "high", kind: "chat" }),
    milestoneRecord({ sessionId: "x", entry: "rules", answer: "medium", kind: "gate" }),
  ];
  expect(rulesFallbackShare(records)).toBe(25);
  expect(noopShare(records)).toBe(50);
});
