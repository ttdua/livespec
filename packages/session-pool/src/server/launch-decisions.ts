import type { Effort, ModelRef, SessionId } from "@livespec/contracts";

/** The model and effort chosen for a launch, with the record of the decision. */
export type Decided = {
  readonly model: ModelRef;
  readonly effort: Effort;
  readonly decisionId: string | null;
};

/**
 * In-memory by design: the decision of a launch that waits for a slot, so the decider list is
 * asked once. Everything else a launch needs is in the stored row.
 */
export type LaunchDecisions = {
  decision(s: SessionId): Decided | undefined;
  keepDecision(s: SessionId, decided: Decided): void;
  forget(s: SessionId): void;
};

export function createLaunchDecisions(): LaunchDecisions {
  const decisions = new Map<SessionId, Decided>();
  return {
    decision: (s) => decisions.get(s),
    keepDecision: (s, decided) => void decisions.set(s, decided),
    forget: (s) => void decisions.delete(s),
  };
}
