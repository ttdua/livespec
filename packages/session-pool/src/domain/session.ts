import type { PoolSessionState } from "./values.ts";

export type SessionEvent =
  | "launch"
  | "created"
  | "launch-failed"
  | "turn-start"
  | "turn-end"
  | "rest"
  | "reattach"
  | "stop"
  | "agent-exited";

const LIVE: readonly PoolSessionState[] = ["starting", "idle", "running"];

export const isLive = (state: PoolSessionState): boolean => LIVE.includes(state);

export const isOver = (state: PoolSessionState): boolean =>
  state === "closed" || state === "failed";

const TABLE: Partial<Record<PoolSessionState, Partial<Record<SessionEvent, PoolSessionState>>>> = {
  pending: { launch: "starting", "launch-failed": "failed", stop: "closed" },
  starting: {
    created: "idle",
    "launch-failed": "failed",
    stop: "closed",
    "agent-exited": "failed",
  },
  idle: { "turn-start": "running", rest: "resting", stop: "closed", "agent-exited": "failed" },
  running: { "turn-end": "idle", stop: "closed", "agent-exited": "failed" },
  resting: { reattach: "idle", stop: "closed", "agent-exited": "failed" },
};

/** Next state, or `invalid` when the event does not apply; `closed` and `failed` are final. */
export function transition(
  state: PoolSessionState,
  ev: SessionEvent,
): PoolSessionState | "invalid" {
  return TABLE[state]?.[ev] ?? "invalid";
}
