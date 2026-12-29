import type { Effort, ModelRef, SessionId } from "@livespec/contracts";
import type { LaunchBlockReason } from "./deps.ts";

/** The model and effort chosen for a launch, with the record of the decision. */
export type Decided = {
  readonly model: ModelRef;
  readonly effort: Effort;
  readonly decisionId: string | null;
};

/**
 * In-memory by design: the decision of a launch that waits for a slot, or the refusal of one that
 * got none, so the decider list is asked once. Everything else a launch needs is in the stored row.
 */
export type LaunchDecisions = {
  decision(s: SessionId): Decided | undefined;
  keepDecision(s: SessionId, decided: Decided): void;
  /** Forgets the kept decision, so the next attempt decides anew. */
  dropDecision(s: SessionId): void;
  /** Remembers that the decider list found no candidate for these inputs. */
  keepRefusal(s: SessionId, inputs: string): void;
  /** Whether the latest refusal of the session was for exactly these inputs. */
  isRefused(s: SessionId, inputs: string): boolean;
  warnedReadOnly(s: SessionId): boolean;
  markWarnedReadOnly(s: SessionId): void;
  warnedSandbox(s: SessionId): boolean;
  markWarnedSandbox(s: SessionId): void;
  warnedOpenWork(s: SessionId): boolean;
  markWarnedOpenWork(s: SessionId): void;
  /** Keeps the first block of the session; later ones are ignored. */
  markBlocked(s: SessionId, reason: LaunchBlockReason): void;
  /** The kept block, once per session: `undefined` after it was taken. */
  takeBlocked(s: SessionId): LaunchBlockReason | undefined;
  /** Records that the tier cut points changed. */
  cutPointsChanged(): void;
  /** How often the tier cut points changed since the start. */
  cutPoints(): number;
  forget(s: SessionId): void;
};

export function createLaunchDecisions(): LaunchDecisions {
  const decisions = new Map<SessionId, Decided>();
  const refusals = new Map<SessionId, string>();
  const warned = new Set<SessionId>();
  const warnedSandbox = new Set<SessionId>();
  const warnedOpenWork = new Set<SessionId>();
  const blocked = new Map<SessionId, LaunchBlockReason | "taken">();
  let cutPoints = 0;
  return {
    cutPointsChanged: () => void (cutPoints += 1),
    cutPoints: () => cutPoints,
    markBlocked: (s, reason) => void (blocked.has(s) || blocked.set(s, reason)),
    takeBlocked: (s) => {
      const reason = blocked.get(s);
      if (reason === undefined || reason === "taken") return undefined;
      blocked.set(s, "taken");
      return reason;
    },
    decision: (s) => decisions.get(s),
    keepDecision: (s, decided) => void decisions.set(s, decided),
    dropDecision: (s) => void decisions.delete(s),
    keepRefusal: (s, inputs) => void refusals.set(s, inputs),
    isRefused: (s, inputs) => refusals.get(s) === inputs,
    warnedReadOnly: (s) => warned.has(s),
    markWarnedReadOnly: (s) => void warned.add(s),
    warnedSandbox: (s) => warnedSandbox.has(s),
    markWarnedSandbox: (s) => void warnedSandbox.add(s),
    warnedOpenWork: (s) => warnedOpenWork.has(s),
    markWarnedOpenWork: (s) => void warnedOpenWork.add(s),
    forget: (s) => {
      decisions.delete(s);
      refusals.delete(s);
      warned.delete(s);
      warnedSandbox.delete(s);
      warnedOpenWork.delete(s);
      blocked.delete(s);
    },
  };
}
