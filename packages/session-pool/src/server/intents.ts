import type { Effort, ModelRef, SessionId } from "@livespec/contracts";

/** The model and effort chosen for a launch. */
export type Decided = { readonly model: ModelRef; readonly effort: Effort };

/** What the opener asked for that the stored session row does not keep. */
export type LaunchIntent = {
  readonly userModel?: ModelRef;
  readonly userEffort?: Effort;
  readonly pack?: { readonly versionId: string; readonly phaseId: string };
  /** Kept until the launch succeeds, so a launch waiting for a slot decides once. */
  readonly decided?: Decided;
};

/** In-memory by design: a pending session reopened after a restart launches without them. */
export type LaunchIntents = {
  set(s: SessionId, i: LaunchIntent): void;
  get(s: SessionId): LaunchIntent;
  keepDecision(s: SessionId, decided: Decided): void;
  forget(s: SessionId): void;
};

export function createLaunchIntents(): LaunchIntents {
  const intents = new Map<SessionId, LaunchIntent>();
  return {
    set: (s, i) => void intents.set(s, i),
    get: (s) => intents.get(s) ?? {},
    keepDecision: (s, decided) => void intents.set(s, { ...intents.get(s), decided }),
    forget: (s) => void intents.delete(s),
  };
}
