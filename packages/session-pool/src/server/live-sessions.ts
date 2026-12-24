import type { SessionId } from "@livespec/contracts";
import type { TurnRecord } from "../domain/turn-record.ts";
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

/**
 * A working directory as requested and, when it differs, with symbolic links resolved. An agent
 * names files in either form.
 */
export type WorkingDirectory = readonly [requested: string, resolved?: string];

/** What a session's activity rows need of its launch. */
export type LaunchFacts = {
  /** Removed from the session's activity rows; kept in memory only. */
  readonly secrets: readonly string[];
  /** Where the agent works; the working copy for a role that has one. */
  readonly cwd: WorkingDirectory;
};

/** What the pool remembers about one watched session between its updates. */
export type LiveSession = LaunchFacts & {
  /** Ends the port subscription and the read watch. */
  readonly unsubscribe: () => void;
  /** The latest turn started since the session was watched. */
  openTurn: TurnRecord | undefined;
  /** Set before the pool closes the agent session itself, so its exit is not a failure. */
  closing: boolean;
  /** Number of turns started since the session was watched. */
  turn: number;
  turnStartedAt: Date | undefined;
  /** Turn ends the agent reported, counted as they arrive and not when the chain applies them. */
  turnEnds: number;
  /**
   * The unredacted text and the turn of the last activity row while it is a message that the
   * next chunk may join; kept in memory only.
   */
  openMessage: { readonly turn: number; readonly text: string } | undefined;
  lastCacheRead: number | undefined;
  /** An effort change was sent and the next turn has not ended yet. */
  effortChanged: boolean;
  /** The running effort batch of the session, if any. */
  effortBatch: EffortBatch | undefined;
};

/** The only owner of the in-memory map of watched sessions. */
export type LiveSessions = {
  track(s: SessionId, unsubscribe: () => void, launch: LaunchFacts): LiveSession;
  get(s: SessionId): LiveSession | undefined;
  /** Ends the subscriptions and forgets the session. */
  untrack(s: SessionId): void;
  ids(): readonly SessionId[];
};

export function createLiveSessions(): LiveSessions {
  const sessions = new Map<SessionId, LiveSession>();
  return {
    track(s, unsubscribe, launch) {
      sessions.get(s)?.unsubscribe();
      const live: LiveSession = {
        ...launch,
        unsubscribe,
        openTurn: undefined,
        closing: false,
        turn: 0,
        turnStartedAt: undefined,
        turnEnds: 0,
        openMessage: undefined,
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
