import type { SessionUpdate } from "@livespec/contracts";
import { agentReport, type ReportFilter } from "./agent-report.ts";
import type { TurnRecord } from "./turn-record.ts";

/**
 * A turn as it is collected in memory: its record, the message being written, whether that message
 * must not be used and whether an earlier message left a fenced block open.
 */
export type OpenTurn = {
  readonly record: TurnRecord;
  readonly message: string;
  readonly broken: boolean;
  readonly fenceOpen: boolean;
};

/** A running turn with nothing done yet. */
export function startTurn(seq: number, at: Date): OpenTurn {
  const record: TurnRecord = { seq, state: "running", toolCalls: 0, failedToolCalls: 0, at };
  return { record, message: "", broken: false, fenceOpen: false };
}

type Context = { readonly at: Date; readonly filter: ReportFilter };

/** Closes the open message; `used` is whether its text may become the report. */
function closeMessage(turn: OpenTurn, ctx: Context, used: boolean): OpenTurn {
  const { report, fenceOpen } = agentReport(turn.message, ctx.filter);
  const kept = used && !turn.broken && !turn.fenceOpen ? report : undefined;
  return {
    record: kept === undefined ? turn.record : { ...turn.record, report: kept, at: ctx.at },
    message: "",
    broken: false,
    fenceOpen: turn.fenceOpen || fenceOpen,
  };
}

function countCall(turn: OpenTurn, failed: boolean, at: Date): OpenTurn {
  const { toolCalls, failedToolCalls } = turn.record;
  const record: TurnRecord = {
    ...turn.record,
    toolCalls: toolCalls + 1,
    failedToolCalls: failedToolCalls + (failed ? 1 : 0),
    at,
  };
  return { ...turn, record };
}

function endTurn(
  turn: OpenTurn,
  state: "completed" | "interrupted" | "failed",
  ctx: Context,
): OpenTurn {
  const closed = closeMessage(turn, ctx, state === "completed");
  return { ...closed, record: { ...closed.record, state, at: ctx.at } };
}

/**
 * The turn after an update; a turn that is not running takes none. `record` is the same object
 * unless something to store changed.
 */
export function advanceTurn(turn: OpenTurn, u: SessionUpdate, ctx: Context): OpenTurn {
  if (turn.record.state !== "running") return turn;
  switch (u.kind) {
    case "message":
      return { ...turn, message: turn.message + u.text };
    case "warning":
      return turn.message === "" ? turn : { ...turn, broken: true };
    case "tool-call":
      return u.status === "started"
        ? closeMessage(turn, ctx, true)
        : countCall(turn, u.status === "failed", ctx.at);
    case "turn-ended":
      return endTurn(turn, u.reason, ctx);
    case "turn-started":
    case "permission":
    case "exited":
      break;
  }
  return turn;
}
