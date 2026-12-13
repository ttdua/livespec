import type { SessionUpdate } from "@livespec/contracts";
import type { ActivityRow } from "./values.ts";

export type ActivityChange = { readonly replace?: ActivityRow; readonly add?: ActivityRow };

/** What the caller knows and the pure domain cannot: the time, and the turn of `last`. */
export type ActivityContext = { readonly at: Date; readonly lastTurn?: number };

type Shown = Pick<ActivityRow, "kind" | "text">;

function describe(u: SessionUpdate): Shown | undefined {
  if (u.kind === "message") return { kind: "message", text: u.text };
  if (u.kind === "tool-call") return { kind: "tool-call", text: `${u.name} ${u.status}` };
  if (u.kind === "warning") return { kind: "warning", text: u.message };
  if (u.kind === "permission") {
    return { kind: "permission", text: `${u.tool} (${u.toolKind}) ${u.decision}: ${u.reason}` };
  }
  return undefined;
}

/**
 * Maps an update to a row change. Consecutive `message` updates of one turn merge into the
 * last row; any other row, or a message of a new turn, adds one. Updates that are not shown
 * (turn start and end, exit) change nothing.
 */
export function appendActivity(
  last: ActivityRow | undefined,
  u: SessionUpdate,
  turn: number,
  ctx: ActivityContext,
): ActivityChange {
  const row = describe(u);
  if (row === undefined) return {};
  if (row.kind === "message" && last?.kind === "message" && ctx.lastTurn === turn) {
    return { replace: { ...last, text: last.text + row.text } };
  }
  return { add: { seq: (last?.seq ?? 0) + 1, kind: row.kind, text: row.text, at: ctx.at } };
}
