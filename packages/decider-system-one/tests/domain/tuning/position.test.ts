import { expect, test } from "bun:test";
import { defined } from "../../testing/defined.ts";
import { EFFORT_SEED } from "../../../src/domain/effort-params.ts";
import { TIER_SEED } from "../../../src/domain/tier-params.ts";
import { effortMix } from "../../../src/domain/tuning/mix.ts";
import {
  effortCuts,
  sameCuts,
  tierCuts,
  withinAnchor,
} from "../../../src/domain/tuning/position.ts";

const standard = defined(EFFORT_SEED[1]);
const at = new Date(0);

test("Known window", () => {
  const samples = Array.from({ length: 100 }, (_, i) => ({
    score: Math.round((i + 1) * 3) / 100,
    sessionId: "s",
    segment: 0,
    at,
  }));
  const next = effortCuts(samples, { low: 10, medium: 30, high: 40, xhigh: 20 }, standard);
  expect([next.lowMax, next.mediumMax, next.highMax]).toEqual([0.3, 1.2, 2.4]);
  expect(next.lowerMargin).toBe(standard.lowerMargin);
  expect(effortMix(samples, next)).toEqual({ low: 10, medium: 30, high: 40, xhigh: 20 });
});

const tierAt = (score: number, frontierOffered: boolean) => ({ score, frontierOffered, at });

test("Basic share zero", () => {
  const premium = defined(TIER_SEED[2]);
  const samples = Array.from({ length: 100 }, (_, i) => tierAt((i + 1) / 40, false));
  const next = tierCuts(samples, { basic: 0, broad: 50, deep: 47, frontier: 3 }, premium, 100);
  expect(next.basicMax).toBeUndefined();
  expect(next.broadMax).toBe(1.25);
});

test("Few frontier-offered samples", () => {
  const standardTier = defined(TIER_SEED[1]);
  const samples = Array.from({ length: 300 }, (_, i) => tierAt((i + 1) / 100, i % 5 === 0));
  const next = tierCuts(
    samples,
    { basic: 20, broad: 53, deep: 26, frontier: 1 },
    standardTier,
    100,
  );
  expect(next.frontierMin).toBe(standardTier.frontierMin);
});

test("frontierMin is computed from at least minWindow frontier-offered samples", () => {
  const standardTier = defined(TIER_SEED[1]);
  const samples = Array.from({ length: 200 }, (_, i) => tierAt((i + 1) / 100, true));
  const next = tierCuts(
    samples,
    { basic: 20, broad: 53, deep: 26, frontier: 2 },
    standardTier,
    100,
  );
  expect(next.frontierMin).toBe(1.97);
});

test("a frontier cap of 0 leaves no frontierMin", () => {
  const budget = { mode: "budget" as const, broadMax: 1.868, frontierMin: 2.5 };
  const samples = Array.from({ length: 200 }, (_, i) => tierAt((i + 1) / 100, true));
  const next = tierCuts(samples, { basic: 50, broad: 40, deep: 10, frontier: 0 }, budget, 100);
  expect(next.frontierMin).toBeUndefined();
});

test("Value outside the anchor", () => {
  const seed = { lowMax: 0.38, mediumMax: 0.98, highMax: 1.83 };
  const refused = withinAnchor({ ...seed, highMax: 2.7 }, seed, 0.75);
  expect(refused.ok).toBe(false);
  expect(withinAnchor({ ...seed, highMax: 2.58 }, seed, 0.75).ok).toBe(true);
});

test("a none seed is bounded only by 0..3", () => {
  const seed = { broadMax: 1.36 };
  expect(withinAnchor({ basicMax: 2.9, broadMax: 1.4 }, seed, 0.75).ok).toBe(true);
  expect(withinAnchor({ basicMax: 3.2, broadMax: 1.4 }, seed, 0.75).ok).toBe(false);
  expect(withinAnchor({ basicMax: -0.1, broadMax: 1.4 }, seed, 0.75).ok).toBe(false);
});

test("sameCuts compares with EPS and absent keys", () => {
  expect(sameCuts({ broadMax: 0.1 + 0.2 }, { broadMax: 0.3 })).toBe(true);
  expect(sameCuts({ broadMax: 1, frontierMin: 2 }, { broadMax: 1 })).toBe(false);
  expect(sameCuts({ broadMax: 1 }, { broadMax: 1.1 })).toBe(false);
});
