import type { SessionId } from "@livespec/contracts";
import type { OpenTurn } from "../domain/turn.ts";
import type { StoredTrigger } from "../store/index.ts";
import type { Asked } from "./effort-ask.ts";

/** The claim of one session on its undecided triggers; the promise covers only the decider call. */
export type EffortBatch = {
  readonly decision: Promise<{
    readonly triggers: readonly StoredTrigger[];
    readonly asked: Asked;
  }>;
  /** Set by whoever applies the decision first; the other skips. */
  applied: boolean;
};

/** What the pool remembers about one watched session between its updates. */
export type LiveSession = {
  /** Ends the port subscription and the read watch. */
  readonly unsubscribe: () => void;
  /** Values the session's servers were given; held in memory only. */
  readonly secrets: readonly string[];
  /** The latest turn started since the session was watched. */
  openTurn: OpenTurn | undefined;
  /** Set before the pool closes the agent session itself, so its exit is not a failure. */
  closing: boolean;
  /** Number of turns started since the session was watched. */
  turn: number;
  turnStartedAt: Date | undefined;
  /** The turn of the last activity row. */
  lastRowTurn: number | undefined;
  lastCacheRead: number | undefined;
  /** An effort change was sent and the next turn has not ended yet. */
  effortChanged: boolean;
  /** The running effort batch of the session, if any. */
  effortBatch: EffortBatch | undefined;
};

/** The only owner of the in-memory map of watched sessions. */
export type LiveSessions = {
  track(s: SessionId, unsubscribe: () => void, secrets: readonly string[]): LiveSession;
  get(s: SessionId): LiveSession | undefined;
  /** Ends the subscriptions and forgets the session. */
  untrack(s: SessionId): void;
  ids(): readonly SessionId[];
};

export function createLiveSessions(): LiveSessions {
  const sessions = new Map<SessionId, LiveSession>();
  return {
    track(s, unsubscribe, secrets) {
      sessions.get(s)?.unsubscribe();
      const live: LiveSession = {
        unsubscribe,
        secrets,
        openTurn: undefined,
        closing: false,
        turn: 0,
        turnStartedAt: undefined,
        lastRowTurn: undefined,
        lastCacheRead: undefined,
        effortChanged: false,
        effortBatch: undefined,
      };
      sessions.set(s, live);
      return live;
    },
    get: (s) => sessions.get(s),
    untrack(s) {
      sessions.get(s)?.unsubscribe();
      sessions.delete(s);
    },
    ids: () => [...sessions.keys()],
  };
}
