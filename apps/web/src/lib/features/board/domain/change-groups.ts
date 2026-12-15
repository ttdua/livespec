import type { ChangeId, PhaseKind } from "@livespec/contracts";
import { PHASE_KINDS } from "@livespec/contracts";
import type { ChangeRow } from "@livespec/changes";
import { orderRows } from "./order.ts";
import { statusLine } from "./status-line.ts";
import type { BoardAction, BoardGroup, BoardRow } from "./types.ts";

const PHASE_LABEL: Record<PhaseKind, string> = {
  specify: "Define",
  plan: "Plan",
  build: "Build",
  review: "Review",
  ship: "Ship",
};

function actionsOf(row: ChangeRow): BoardAction[] {
  if (row.status.status === "ready") return ["start"];
  return row.state.stage === "started" && !row.state.paused ? ["pause"] : [];
}

function outcomeOf(row: ChangeRow): BoardRow["outcome"] {
  if (row.status.status === "done") return "Shipped";
  return row.status.status === "abandoned" ? "Abandoned" : undefined;
}

function toRow(
  row: ChangeRow,
  issues: ReadonlyMap<ChangeId, readonly number[]>,
  names: ReadonlyMap<ChangeId, string>,
): BoardRow {
  const outcome = outcomeOf(row);
  return {
    kind: "change",
    id: row.id,
    name: row.name,
    refs: (issues.get(row.id) ?? []).map((n) => `#${n}`),
    waiting: row.status.status === "waiting-for-you",
    status: row.status.status,
    reasons: statusLine(row.status.reasons, names),
    updatedAt: row.updatedAt.toISOString(),
    ...(outcome === undefined ? {} : { outcome }),
    actions: actionsOf(row),
  };
}

function groupKey(row: ChangeRow): string {
  const { state } = row;
  if (state.stage === "not-started") return "not-started";
  return state.stage === "closed" ? "closed" : state.phase.kind;
}

const GROUPS: readonly { key: string; label: string; folded: boolean }[] = [
  { key: "not-started", label: "Not started", folded: false },
  ...PHASE_KINDS.map((kind) => ({ key: kind, label: PHASE_LABEL[kind], folded: false })),
  { key: "closed", label: "Closed", folded: true },
];

/** Changes grouped in flow order; empty groups are omitted. */
export function changeGroups(
  rows: readonly ChangeRow[],
  issues: ReadonlyMap<ChangeId, readonly number[]>,
): BoardGroup[] {
  const names = new Map(rows.map((r) => [r.id, r.name]));
  return GROUPS.flatMap(({ key, label, folded }) => {
    const inGroup = rows.filter((r) => groupKey(r) === key).map((r) => toRow(r, issues, names));
    return inGroup.length === 0 ? [] : [{ key, label, folded, rows: orderRows(inGroup) }];
  });
}
