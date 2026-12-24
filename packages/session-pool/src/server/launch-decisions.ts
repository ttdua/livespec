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
  warnedReadOnly(s: SessionId): boolean;
  markWarnedReadOnly(s: SessionId): void;
  warnedSandbox(s: SessionId): boolean;
  markWarnedSandbox(s: SessionId): void;
  forget(s: SessionId): void;
};

export function createLaunchDecisions(): LaunchDecisions {
  const decisions = new Map<SessionId, Decided>();
  const warned = new Set<SessionId>();
  const warnedSandbox = new Set<SessionId>();
  return {
    decision: (s) => decisions.get(s),
    keepDecision: (s, decided) => void decisions.set(s, decided),
    warnedReadOnly: (s) => warned.has(s),
    markWarnedReadOnly: (s) => void warned.add(s),
    warnedSandbox: (s) => warnedSandbox.has(s),
    markWarnedSandbox: (s) => void warnedSandbox.add(s),
    forget: (s) => {
      decisions.delete(s);
      warned.delete(s);
      warnedSandbox.delete(s);
    },
  };
}
