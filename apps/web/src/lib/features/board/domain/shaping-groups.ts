import type { ShapingRow, ShapingStatus } from "@livespec/shapings";
import { orderRows } from "./order.ts";
import type { BoardGroup, BoardRow } from "./types.ts";

const GROUPS: readonly { status: ShapingStatus; label: string; folded: boolean }[] = [
  { status: "waiting-for-you", label: "Waiting for you", folded: false },
  { status: "investigating", label: "Investigating", folded: false },
  { status: "discussing", label: "Discussing", folded: false },
  { status: "queued", label: "Queued", folded: false },
  { status: "approved", label: "Approved", folded: true },
  { status: "declined", label: "Declined", folded: true },
];

function refsOf(sources: ShapingRow["sources"]): string[] {
  return sources.map((s) =>
    s.kind === "issue" ? `#${s.number}` : s.kind === "message" ? "chat" : s.ref,
  );
}

function toRow(row: ShapingRow): BoardRow {
  return {
    kind: "shaping",
    id: row.id,
    name: row.title,
    refs: refsOf(row.sources),
    waiting: row.status === "waiting-for-you",
    status: row.status,
    reasons: [row.status === "waiting-for-you" ? "waiting" : row.status],
    updatedAt: row.updatedAt.toISOString(),
    actions: [],
  };
}

/** Shapings grouped by derived status; empty groups are omitted. */
export function shapingGroups(rows: readonly ShapingRow[]): BoardGroup[] {
  return GROUPS.flatMap(({ status, label, folded }) => {
    const inGroup = rows.filter((r) => r.status === status).map(toRow);
    return inGroup.length === 0 ? [] : [{ key: status, label, folded, rows: orderRows(inGroup) }];
  });
}
