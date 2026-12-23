import type { ProjectMode } from "@livespec/contracts";
import { EFFORT_SEED } from "../../src/domain/effort-params.ts";
import { POLICY_SEED } from "../../src/domain/tuning/policy.ts";
import type { ModeInput, StepInput, TargetMix } from "../../src/domain/tuning/types.ts";
import { TIER_SEED } from "../../src/domain/tier-params.ts";
import type { DecisionRecord } from "../../src/domain/records.ts";
import { defined } from "./defined.ts";
import { sessionRecord } from "./tuning-records.ts";

const INDEX = { budget: 0, standard: 1, premium: 2 } as const;
const SET_AT = new Date(0);

export const effortTarget = (mode: ProjectMode): Extract<TargetMix, { kind: "effort" }> => ({
  mode,
  kind: "effort",
  shares: { low: 10, medium: 30, high: 40, xhigh: 20 },
  setAt: SET_AT,
});

export const tierTarget = (mode: ProjectMode): Extract<TargetMix, { kind: "tier" }> => ({
  mode,
  kind: "tier",
  shares: { basic: 20, broad: 53, deep: 26, frontier: 1 },
  setAt: SET_AT,
});

/** `count` scores `start + k × step`, k = 1…count. */
export const ramp = (start: number, step: number, count: number): number[] =>
  Array.from({ length: count }, (_, k) => Math.round((start + (k + 1) * step) * 1e6) / 1e6);

/** Effort scores far too low for 10/30/40/20: raising spending is due. */
export const LOW_HEAVY = [
  ...ramp(0, 0.01, 22),
  ...ramp(0.4, 0.01, 30),
  ...ramp(1, 0.02, 32),
  ...ramp(1.9, 0.05, 16),
];

/** Effort scores with far too many `xhigh`: a lowering is due. */
export const HIGH_HEAVY = [
  ...ramp(0, 0.01, 4),
  ...ramp(0.4, 0.01, 26),
  ...ramp(1, 0.02, 30),
  ...ramp(1.9, 0.02, 40),
];

/** Tier scores with too many `basic` for 20/53/26/1: a raise is due. */
export const BASIC_HEAVY = [
  ...ramp(0.5, 0.005, 90),
  ...ramp(1.2, 0.0133, 30),
  ...ramp(1.7, 0.015, 20),
  ...ramp(2.2, 0.03, 10),
];

export const BASE = Date.UTC(2026, 5, 1);

/** The instant of the k-th record of a window: one second apart. */
export const instantOf = (k: number): Date => new Date(BASE + k * 1000);

export const effortRecords = (mode: ProjectMode, scores: readonly number[]): DecisionRecord[] =>
  scores.map((effortScore, k) => sessionRecord({ mode, effortScore, at: instantOf(k) }));

export const tierRecords = (mode: ProjectMode, scores: readonly number[]): DecisionRecord[] =>
  scores.map((tierScore, k) => sessionRecord({ mode, tierScore, at: instantOf(k) }));

export function modeInput(mode: ProjectMode, decisions: readonly DecisionRecord[]): ModeInput {
  return {
    mode,
    effort: defined(EFFORT_SEED[INDEX[mode]]),
    tier: defined(TIER_SEED[INDEX[mode]]),
    targets: { effort: effortTarget(mode), tier: tierTarget(mode) },
    decisions,
  };
}

export function stepInput(modes: readonly ModeInput[], rest: Partial<StepInput> = {}): StepInput {
  return {
    now: new Date(Date.UTC(2027, 0, 1)),
    policy: POLICY_SEED,
    seeds: { effort: EFFORT_SEED, tier: TIER_SEED },
    modes,
    states: [],
    awaiting: [],
    ...rest,
  };
}
