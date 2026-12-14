import type { TuningParameter } from "@livespec/contracts";
import { creationPairs, raisedShare } from "./creation.ts";
import { guard } from "./guard.ts";
import { planCutSet, type CutSetPlan } from "./candidate.ts";
import { type ChangeAction, type ModeInput, type StateAction, type StepInput } from "./types.ts";

type Kind = "effort" | "tier";

export type CutSetOutcome = {
  readonly records: readonly StateAction[];
  readonly candidate?: ChangeAction & { readonly distance: number };
  readonly needQuality: boolean;
};

const EMPTY: CutSetOutcome = { records: [], needQuality: false };
const parameterOf = (kind: Kind): TuningParameter =>
  kind === "effort" ? "effort-cuts" : "tier-cuts";

function recordOf(
  mode: ModeInput,
  kind: Kind,
  action: Pick<StateAction, "kind" | "reason"> & Partial<StateAction>,
): StateAction {
  return { parameter: parameterOf(kind), mode: mode.mode, ...action };
}

function dueLowering(
  mode: ModeInput,
  kind: Kind,
  plan: Extract<CutSetPlan, { kind: "lower-due" }>,
  input: StepInput,
): CutSetOutcome {
  const pending = (reason: string, metrics = plan.metrics): CutSetOutcome => ({
    records: [recordOf(mode, kind, { kind: "pending", reason, at: input.now, metrics })],
    needQuality: false,
  });
  if (input.qualityFailed === true) return pending("quality unavailable");
  const report = input.quality?.guard;
  if (report === undefined) return { records: [], needQuality: true };
  const groups = kind === "effort" ? report.byEffort : report.byTier;
  const raised = kind === "effort" ? raisedShare(creationPairs(mode.decisions)) : undefined;
  const verdict = guard(plan.pairs, groups, raised, input.policy, kind);
  const metrics = { ...plan.metrics, guard: verdict.snapshot };
  if (!verdict.holds) return pending(verdict.reason ?? "quality", metrics);
  return {
    records: [],
    candidate: {
      parameter: parameterOf(kind),
      mode: mode.mode,
      to: plan.to,
      cause: "tune",
      metrics,
      distance: plan.distance,
    },
    needQuality: false,
  };
}

const stateRecord = (
  mode: ModeInput,
  kind: Kind,
  action: Parameters<typeof recordOf>[2],
): CutSetOutcome => ({ records: [recordOf(mode, kind, action)], needQuality: false });

function refusedOutcome(mode: ModeInput, kind: Kind, key: string, input: StepInput): CutSetOutcome {
  const last = input.states.find(
    (s) => s.parameter === parameterOf(kind) && s.mode === mode.mode,
  )?.lastRefused;
  return last === key
    ? EMPTY
    : stateRecord(mode, kind, { kind: "refused", reason: "cuts refused by validation", key });
}

/** What one cut set of one mode contributes to the step: state records and a change candidate. */
export function planCutSetStep(mode: ModeInput, kind: Kind, input: StepInput): CutSetOutcome {
  const plan = planCutSet(mode, kind, input);
  if (plan.kind === "lower-due") return dueLowering(mode, kind, plan, input);
  if (plan.kind === "in-band") {
    return plan.clearPending
      ? stateRecord(mode, kind, { kind: "clear-pending", reason: "back in band" })
      : EMPTY;
  }
  if (plan.kind === "drift") return stateRecord(mode, kind, { kind: "drift", reason: plan.reason });
  if (plan.kind === "refused") return refusedOutcome(mode, kind, plan.key, input);
  if (plan.kind === "raise") {
    const { to, metrics, distance } = plan;
    return {
      records: [],
      candidate: {
        parameter: parameterOf(kind),
        mode: mode.mode,
        to,
        cause: "tune",
        metrics,
        distance,
      },
      needQuality: false,
    };
  }
  if (plan.kind === "lower-pending") {
    const { reason, metrics } = plan;
    return stateRecord(mode, kind, { kind: "pending", reason, at: input.now, metrics });
  }
  return EMPTY;
}
