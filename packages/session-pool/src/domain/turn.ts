import type { SessionUpdate } from "@livespec/contracts";
import type { TurnRecord } from "./turn-record.ts";

/** A running turn with nothing done yet. */
export function startTurn(seq: number, at: Date): TurnRecord {
  return { seq, state: "running", toolCalls: 0, failedToolCalls: 0, at };
}

/**
 * The turn after an update at `at`; a turn that is not running takes none. The same object is
 * returned unless something to store changed.
 */
export function advanceTurn(turn: TurnRecord, u: SessionUpdate, at: Date): TurnRecord {
  if (turn.state !== "running") return turn;
  switch (u.kind) {
    case "tool-call":
      return u.status === "started"
        ? turn
        : {
            ...turn,
            toolCalls: turn.toolCalls + 1,
            failedToolCalls: turn.failedToolCalls + (u.status === "failed" ? 1 : 0),
            at,
          };
    case "turn-ended":
      return { ...turn, state: u.reason, at };
    case "message":
    case "warning":
    case "turn-started":
    case "permission":
    case "exited":
      break;
  }
  return turn;
}
