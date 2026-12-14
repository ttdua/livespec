import { creationPairs, raisedShare } from "./creation.ts";
import { countAfter } from "./eligibility.ts";
import { planMarginCheck } from "./margin-action.ts";
import { effortSamples, tierSamples } from "./samples.ts";
import { revertDue, type RevertVerdict } from "./revert.ts";
import {
  ownValue,
  type ChangeAction,
  type ModeInput,
  type QualityReport,
  type StateAction,
  type StepInput,
  type TuningHistoryEntry,
  type TuningState,
} from "./types.ts";

export type CheckOutcome = {
  readonly records: readonly StateAction[];
  readonly change?: ChangeAction;
  readonly needQuality: boolean;
};

const NONE: CheckOutcome = { records: [], needQuality: false };

const checked = (
  entry: TuningHistoryEntry,
  reason: string,
  metrics = entry.metrics,
): CheckOutcome => ({
  records: [
    {
      kind: "checked",
      parameter: entry.parameter,
      mode: entry.mode,
      reason,
      key: entry.id,
      metrics,
    },
  ],
  needQuality: false,
});

const revertOf = (entry: TuningHistoryEntry, metrics: ChangeAction["metrics"]): CheckOutcome => ({
  records: [
    {
      kind: "checked",
      parameter: entry.parameter,
      mode: entry.mode,
      reason: "reverted",
      key: entry.id,
    },
  ],
  change: {
    parameter: entry.parameter,
    mode: entry.mode,
    to: entry.from,
    cause: "revert",
    revertsId: entry.id,
    metrics,
  },
  needQuality: false,
});

function verdictOutcome(
  entry: TuningHistoryEntry,
  verdict: RevertVerdict,
  metrics: ChangeAction["metrics"],
): CheckOutcome {
  if (verdict === "revert") return revertOf(entry, metrics);
  if (verdict === "skip") return checked(entry, "skipped: values changed since");
  if (verdict === "keep") return checked(entry, "kept", metrics);
  return NONE;
}

function marginCheck(mode: ModeInput, entry: TuningHistoryEntry, input: StepInput): CheckOutcome {
  const { verdict, metrics } = planMarginCheck(mode, entry, input);
  return verdictOutcome(entry, verdict, { ...metrics, reason: "flip-flops did not fall" });
}

const sampleTimes = (mode: ModeInput, entry: TuningHistoryEntry, input: StepInput): Date[] =>
  (entry.parameter === "effort-cuts"
    ? effortSamples(mode.decisions, input.policy.window)
    : tierSamples(mode.decisions, input.policy.window)
  ).map((s) => s.at);

function cutCheck(
  mode: ModeInput,
  entry: TuningHistoryEntry,
  state: TuningState,
  input: StepInput,
): CheckOutcome {
  const since = state.awaitingCheck?.at ?? entry.at;
  if (countAfter(sampleTimes(mode, entry, input), since) < input.policy.cooldown) return NONE;
  if (input.qualityFailed === true) return NONE;
  const report: QualityReport | undefined = input.quality?.revert[entry.id];
  if (report === undefined) return { records: [], needQuality: true };
  const isEffort = entry.parameter === "effort-cuts";
  const raised = isEffort
    ? raisedShare(creationPairs(mode.decisions.filter((r) => r.occurredAt > entry.at)))
    : undefined;
  const current = isEffort
    ? ownValue("effort-cuts", mode.effort)
    : ownValue("tier-cuts", mode.tier);
  const groups = isEffort ? report.byEffort : report.byTier;
  const verdict = revertDue(entry, current, groups, raised, input.policy);
  const metrics = {
    reason: "quality fell after the lowering",
    ...(raised === undefined ? {} : { guard: { pairs: [], raisedShare: raised } }),
  };
  return verdictOutcome(entry, verdict, metrics);
}

/** The revert check of one awaiting state, or nothing while it is not due. */
export function planRevertCheck(state: TuningState, input: StepInput): CheckOutcome {
  const entry = input.awaiting.find((e) => e.id === state.awaitingCheck?.entryId);
  const mode = input.modes.find((m) => m.mode === state.mode);
  if (entry === undefined || mode === undefined) return NONE;
  return entry.parameter === "lower-margin"
    ? marginCheck(mode, entry, input)
    : cutCheck(mode, entry, state, input);
}
