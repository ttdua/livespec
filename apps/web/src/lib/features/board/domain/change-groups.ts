import type { ChangeId } from "@livespec/contracts";
import type { ChangeRow } from "@livespec/changes";
import { orderRows } from "./order.ts";
import { phaseLabel } from "#lib/shared/domain/phase-label.ts";
import { statusLine } from "#lib/shared/domain/status-line.ts";
import type { BoardAction, BoardGroup, BoardRow } from "./types.ts";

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

/** Group key of a row: `phase:<id>` for a started row, so a phase id never collides with a fixed key. */
function groupKey(row: ChangeRow): string {
  const { state } = row;
  if (state.stage === "not-started") return "not-started";
  return state.stage === "closed" ? "closed" : `phase:${state.phase.phaseId}`;
}

/**
 * Changes grouped as Not started, the phase ids in `order`, then Closed; empty groups are omitted.
 * `order` must hold the phase id of every started row (as `phaseOrder` returns it): a started row
 * whose phase id is missing from `order` is in no group.
 */
export function changeGroups(
  rows: readonly ChangeRow[],
  issues: ReadonlyMap<ChangeId, readonly number[]>,
  order: readonly string[],
): BoardGroup[] {
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const phases = order.map((id) => ({ key: `phase:${id}`, label: phaseLabel(id), folded: false }));
  const groups = [
    { key: "not-started", label: "Not started", folded: false },
    ...phases,
    { key: "closed", label: "Closed", folded: true },
  ];
  return groups.flatMap(({ key, label, folded }) => {
    const inGroup = rows.filter((r) => groupKey(r) === key).map((r) => toRow(r, issues, names));
    return inGroup.length === 0 ? [] : [{ key, label, folded, rows: orderRows(inGroup) }];
  });
}
