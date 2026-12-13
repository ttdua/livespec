import type { Effort, ModelRef, SessionId } from "@livespec/contracts";

/** What the opener asked for that the stored session row does not keep. */
export type LaunchIntent = {
  readonly userModel?: ModelRef;
  readonly userEffort?: Effort;
  readonly pack?: { readonly versionId: string; readonly phaseId: string };
};

/** In-memory by design: a pending session reopened after a restart launches without them. */
export type LaunchIntents = {
  set(s: SessionId, i: LaunchIntent): void;
  get(s: SessionId): LaunchIntent;
  forget(s: SessionId): void;
};

export function createLaunchIntents(): LaunchIntents {
  const intents = new Map<SessionId, LaunchIntent>();
  return {
    set: (s, i) => void intents.set(s, i),
    get: (s) => intents.get(s) ?? {},
    forget: (s) => void intents.delete(s),
  };
}
