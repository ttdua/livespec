import type { TuningParameter } from "@livespec/contracts";
import { effortCuts, sameCuts, tierCuts, withinAnchor } from "./position.ts";
import { effortSamples, tierSamples } from "./samples.ts";
import { validateParameters } from "../effort-params.ts";
import { validateTierParameters } from "../tier-params.ts";
import { countAfter, cooldownLeft } from "./eligibility.ts";
import { distance, effortMix, meanRank, shiftedPairs, tierMix } from "./mix.ts";
import {
  EPS,
  ownValue,
  type ModeInput,
  type StepInput,
  type TunedValue,
  type TuningMetrics,
  type TuningState,
} from "./types.ts";

type Mix = Readonly<Record<string, number>>;
type Pairs = readonly { readonly lower: string; readonly higher: string }[];

export type CutSetPlan =
  | { readonly kind: "in-band"; readonly clearPending: boolean }
  | { readonly kind: "held"; readonly reason: string }
  | { readonly kind: "drift"; readonly reason: string }
  | { readonly kind: "refused"; readonly key: string }
  | {
      readonly kind: "raise";
      readonly to: TunedValue;
      readonly metrics: TuningMetrics;
      readonly distance: number;
    }
  | {
      readonly kind: "lower-pending";
      readonly reason: string;
      readonly metrics: TuningMetrics;
    }
  | {
      readonly kind: "lower-due";
      readonly to: TunedValue;
      readonly metrics: TuningMetrics;
      readonly distance: number;
      readonly pairs: Pairs;
    };

type Computed = {
  readonly value: TunedValue;
  readonly valid: boolean;
  readonly mix: Mix;
  readonly nextMix: Mix;
};

/** What differs between the effort and the tier cut set, behind one shape. */
type View = {
  readonly parameter: TuningParameter;
  readonly times: readonly Date[];
  readonly target: { readonly setAt: Date; readonly shares: Mix };
  readonly current: TunedValue;
  readonly seed: TunedValue;
  readonly mix: Mix;
  readonly compute: () => Computed;
};

function effortView(mode: ModeInput, input: StepInput): View {
  const samples = effortSamples(mode.decisions, input.policy.window);
  const seed = input.seeds.effort.find((s) => s.mode === mode.mode) ?? mode.effort;
  const mix = effortMix(samples, mode.effort);
  return {
    parameter: "effort-cuts",
    times: samples.map((s) => s.at),
    target: mode.targets.effort,
    current: ownValue("effort-cuts", mode.effort),
    seed: ownValue("effort-cuts", seed),
    mix,
    compute: () => {
      const next = effortCuts(samples, mode.targets.effort.shares, mode.effort);
      return {
        value: ownValue("effort-cuts", next),
        valid: validateParameters(next).ok,
        mix,
        nextMix: effortMix(samples, next),
      };
    },
  };
}

function tierView(mode: ModeInput, input: StepInput): View {
  const samples = tierSamples(mode.decisions, input.policy.window);
  const seed = input.seeds.tier.find((s) => s.mode === mode.mode) ?? mode.tier;
  const mix = tierMix(samples, mode.tier).shares;
  return {
    parameter: "tier-cuts",
    times: samples.map((s) => s.at),
    target: mode.targets.tier,
    current: ownValue("tier-cuts", mode.tier),
    seed: ownValue("tier-cuts", seed),
    mix,
    compute: () => {
      const next = tierCuts(samples, mode.targets.tier.shares, mode.tier, input.policy.minWindow);
      return {
        value: ownValue("tier-cuts", next),
        valid: validateTierParameters(next).ok,
        mix,
        nextMix: tierMix(samples, next).shares,
      };
    },
  };
}

const stateOf = (input: StepInput, parameter: TuningParameter, mode: ModeInput): TuningState =>
  input.states.find((s) => s.parameter === parameter && s.mode === mode.mode) ?? {
    parameter,
    mode: mode.mode,
  };

/** The decision of a cut set that needs no new cuts: drift, too few samples, cooldown. */
function heldReason(view: View, state: TuningState, input: StepInput): string | undefined {
  if (state.drift !== undefined) return `drift: ${state.drift.reason}`;
  if (view.times.length < input.policy.minWindow) {
    return `too few samples: ${view.times.length}`;
  }
  return undefined;
}

/** The plan of a lowering: pending first, due after `cooldown` samples since the pending instant. */
function lowering(
  view: View,
  state: TuningState,
  computed: Computed,
  gap: number,
  kind: "effort" | "tier",
  input: StepInput,
): CutSetPlan {
  const metrics: TuningMetrics = { distance: gap, mix: computed.mix };
  if (state.pending === undefined) {
    return { kind: "lower-pending", reason: "waiting for a later look", metrics };
  }
  const seen = countAfter(view.times, state.pending.at);
  if (seen < input.policy.cooldown) {
    return {
      kind: "held",
      reason: `lowering pending: ${seen} of ${input.policy.cooldown} samples`,
    };
  }
  return {
    kind: "lower-due",
    to: computed.value,
    metrics,
    distance: gap,
    pairs: shiftedPairs(computed.mix, computed.nextMix, kind),
  };
}

/** What one cut set of one mode needs this step. */
export function planCutSet(mode: ModeInput, kind: "effort" | "tier", input: StepInput): CutSetPlan {
  const view = kind === "effort" ? effortView(mode, input) : tierView(mode, input);
  const state = stateOf(input, view.parameter, mode);
  const held = heldReason(view, state, input);
  if (held !== undefined) return { kind: "held", reason: held };
  const gap = distance(view.mix, view.target.shares, input.policy, kind);
  if (gap === 0) return { kind: "in-band", clearPending: state.pending !== undefined };
  const left = cooldownLeft(state, view.target, view.times, input.policy);
  if (left > 0) return { kind: "held", reason: `cooldown: ${left} samples left` };
  const computed = view.compute();
  const anchored = withinAnchor(computed.value, view.seed, input.policy.anchor);
  if (!anchored.ok) return { kind: "drift", reason: anchored.reason };
  if (!computed.valid) return { kind: "refused", key: JSON.stringify(computed.value) };
  if (sameCuts(computed.value, view.current)) return { kind: "held", reason: "cuts unchanged" };
  const raises = meanRank(computed.nextMix) - meanRank(computed.mix) > EPS;
  if (raises) {
    return {
      kind: "raise",
      to: computed.value,
      metrics: { distance: gap, mix: computed.mix },
      distance: gap,
    };
  }
  return lowering(view, state, computed, gap, kind, input);
}
