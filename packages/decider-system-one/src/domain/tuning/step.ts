import { PROJECT_MODES } from "@livespec/contracts";
import { planCutSetStep, type CutSetOutcome } from "./cut-set-step.ts";
import { planMargin } from "./margin-action.ts";
import { planRevertCheck } from "./revert-check.ts";
import type { ChangeAction, ModeInput, StateAction, StepInput, StepPlan } from "./types.ts";

const KINDS = ["effort", "tier"] as const;

const inOrder = (modes: readonly ModeInput[]): readonly ModeInput[] =>
  modes.toSorted((a, b) => PROJECT_MODES.indexOf(a.mode) - PROJECT_MODES.indexOf(b.mode));

type Acc = { records: StateAction[]; change?: ChangeAction; needQuality: boolean };

function revertChecks(input: StepInput, acc: Acc): void {
  for (const state of input.states) {
    if (state.awaitingCheck === undefined) continue;
    const out = planRevertCheck(state, input);
    acc.needQuality ||= out.needQuality;
    if (out.change !== undefined && acc.change !== undefined) continue;
    acc.records.push(...out.records);
    if (out.change !== undefined) acc.change = out.change;
  }
}

function cutSets(input: StepInput, acc: Acc): CutSetOutcome["candidate"] {
  let best: CutSetOutcome["candidate"];
  for (const kind of KINDS) {
    for (const mode of inOrder(input.modes)) {
      const out = planCutSetStep(mode, kind, input);
      acc.records.push(...out.records);
      acc.needQuality ||= out.needQuality;
      if (
        out.candidate !== undefined &&
        (best === undefined || out.candidate.distance > best.distance)
      ) {
        best = out.candidate;
      }
    }
  }
  return best;
}

function marginChange(input: StepInput): ChangeAction | undefined {
  return inOrder(input.modes)
    .map((mode) => planMargin(mode, input).change)
    .find((change) => change !== undefined);
}

/** One step: revert checks, cut-set plans, one change, then the margin. */
export function planStep(input: StepInput): StepPlan {
  const acc: Acc = { records: [], needQuality: false };
  revertChecks(input, acc);
  const revertChosen = acc.change !== undefined;
  const asked = acc.needQuality;
  const best = cutSets(input, acc);
  // a chosen revert already has its report; do not ask for a second read for lowerings
  if (revertChosen) acc.needQuality = asked;
  if (acc.change === undefined && best !== undefined) {
    const { distance: _distance, ...change } = best;
    acc.change = change;
  }
  const change = acc.change ?? marginChange(input);
  return {
    records: acc.records,
    needQuality: acc.needQuality,
    ...(change === undefined ? {} : { change }),
  };
}
