import type { EmptyTier, Priority, ProjectMode } from "@livespec/contracts";
import type { RiskSignal, RuleCandidate } from "@livespec/decider";

/** What a session decision is made from, as far as it can change while a launch waits. */
export type LaunchInputs = {
  readonly free: readonly RuleCandidate[];
  readonly busy: readonly RuleCandidate[];
  readonly mode: ProjectMode;
  readonly frontier: boolean;
  readonly emptyTier: EmptyTier;
  readonly reviewerIndependence: boolean;
  readonly priority: Priority;
  readonly signals: readonly RiskSignal[];
  /** How often the tier cut points changed. */
  readonly cutPoints: number;
};

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function candidateKeys(candidates: readonly RuleCandidate[]) {
  return candidates
    .toSorted(
      (a, b) =>
        compare(a.model.agentId, b.model.agentId) || compare(a.model.modelId, b.model.modelId),
    )
    .map((c) => ({
      agentId: c.model.agentId,
      modelId: c.model.modelId,
      tier: c.tier,
      scores: Object.entries(c.scores).toSorted(([a], [b]) => compare(a, b)),
      cost: c.costPerMTokens,
      efforts: c.efforts,
    }));
}

/** A string that is equal for two sets of inputs exactly when no input differs; order is ignored. */
export function launchInputsOf(i: LaunchInputs): string {
  return JSON.stringify([
    candidateKeys(i.free),
    candidateKeys(i.busy),
    i.mode,
    i.frontier,
    i.emptyTier,
    i.reviewerIndependence,
    i.priority,
    i.signals,
    i.cutPoints,
  ]);
}
