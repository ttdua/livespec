import { cooldownLeft } from "./eligibility.ts";
import { flipFlopShare, flipFlopShareAfter, nextMargin } from "./margin.ts";
import { marginRevertDue } from "./revert.ts";
import {
  EPS,
  type ChangeAction,
  type ModeInput,
  type StepInput,
  type TuningHistoryEntry,
  type TuningState,
} from "./types.ts";

const stateOf = (input: StepInput, mode: ModeInput): TuningState =>
  input.states.find((s) => s.parameter === "lower-margin" && s.mode === mode.mode) ?? {
    parameter: "lower-margin",
    mode: mode.mode,
  };

const milestoneTimes = (mode: ModeInput): readonly Date[] =>
  mode.decisions.filter((r) => r.kind === "effort").map((r) => r.occurredAt);

/** The rise of one mode's margin, when the flip-flops call for it and nothing holds it. */
export function planMargin(mode: ModeInput, input: StepInput): { change?: ChangeAction } {
  const { policy } = input;
  const state = stateOf(input, mode);
  if (state.awaitingCheck !== undefined) return {};
  const target = mode.targets.effort;
  if (cooldownLeft(state, target, milestoneTimes(mode), policy) > 0) return {};
  const { share, count } = flipFlopShare(mode.decisions, policy.window);
  if (count < policy.minWindow || share <= policy.flipFlopMax) return {};
  const next = nextMargin(mode.effort.lowerMargin, policy);
  if (next - mode.effort.lowerMargin <= EPS) return {};
  if (state.rejectedMargin !== undefined && Math.abs(state.rejectedMargin - next) <= EPS) {
    return {};
  }
  return {
    change: {
      parameter: "lower-margin",
      mode: mode.mode,
      to: { lowerMargin: next },
      cause: "tune",
      metrics: { flipFlopShare: share },
    },
  };
}

export type MarginCheck = {
  readonly verdict: "revert" | "keep" | "wait";
  readonly metrics: { readonly flipFlopShare: number };
};

/** The revert check of a margin rise: `minWindow` milestone decisions after it are due. */
export function planMarginCheck(
  mode: ModeInput,
  entry: TuningHistoryEntry,
  input: StepInput,
): MarginCheck {
  const after = flipFlopShareAfter(mode.decisions, entry.at);
  return {
    verdict: marginRevertDue(entry, after.share, after.count, input.policy),
    metrics: { flipFlopShare: after.share },
  };
}
