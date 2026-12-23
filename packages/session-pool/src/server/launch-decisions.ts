import type { Effort, ModelRef, SessionId } from "@livespec/contracts";
import type { LaunchBlockReason } from "./deps.ts";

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
  /** Keeps the first block of the session; later ones are ignored. */
  markBlocked(s: SessionId, reason: LaunchBlockReason): void;
  /** The kept block, once per session: `undefined` after it was taken. */
  takeBlocked(s: SessionId): LaunchBlockReason | undefined;
  forget(s: SessionId): void;
};

export function createLaunchDecisions(): LaunchDecisions {
  const decisions = new Map<SessionId, Decided>();
  const warned = new Set<SessionId>();
  const warnedSandbox = new Set<SessionId>();
  const blocked = new Map<SessionId, LaunchBlockReason | "taken">();
  return {
    markBlocked: (s, reason) => void (blocked.has(s) || blocked.set(s, reason)),
    takeBlocked: (s) => {
      const reason = blocked.get(s);
      if (reason === undefined || reason === "taken") return undefined;
      blocked.set(s, "taken");
      return reason;
    },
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
      blocked.delete(s);
    },
  };
}
