import type { SessionId } from "@livespec/contracts";

/** What the pool remembers about one watched session between its updates. */
export type LiveSession = {
  /** Ends the port subscription and the read watch. */
  readonly unsubscribe: () => void;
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
};

/** The only owner of the in-memory map of watched sessions. */
export type LiveSessions = {
  track(s: SessionId, unsubscribe: () => void): LiveSession;
  get(s: SessionId): LiveSession | undefined;
  /** Ends the subscriptions and forgets the session. */
  untrack(s: SessionId): void;
  ids(): readonly SessionId[];
};

export function createLiveSessions(): LiveSessions {
  const sessions = new Map<SessionId, LiveSession>();
  return {
    track(s, unsubscribe) {
      sessions.get(s)?.unsubscribe();
      const live: LiveSession = {
        unsubscribe,
        closing: false,
        turn: 0,
        turnStartedAt: undefined,
        lastRowTurn: undefined,
        lastCacheRead: undefined,
        effortChanged: false,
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
