import type { ChangeId, PhaseKind } from "@livespec/contracts";
import { PHASE_KINDS } from "@livespec/contracts";
import type { ChangeRow, StatusReason } from "@livespec/changes";
import { orderRows } from "./order.ts";
import type { BoardAction, BoardGroup, BoardRow } from "./types.ts";

const PHASE_LABEL: Record<PhaseKind, string> = {
  specify: "Define",
  plan: "Plan",
  build: "Build",
  review: "Review",
  ship: "Ship",
};

const CODE_WORDS: Record<StatusReason["code"], string> = {
  "open-request": "open request",
  "worker-running": "worker running",
  "external-wait": "external wait",
  "work-queued": "work queued",
  "system-problem": "system problem",
  "dependency-not-merged": "waiting for a dependency",
  "dependency-abandoned": "depends on an abandoned change",
  paused: "paused",
  "main-session-missing": "main session missing",
  ready: "ready",
  "in-progress": "in progress",
};

function reasonLine(reason: StatusReason, names: ReadonlyMap<ChangeId, string>): string {
  if (reason.detail !== undefined) return reason.detail;
  const dependency = reason.changeId === undefined ? undefined : names.get(reason.changeId);
  if (dependency !== undefined) {
    if (reason.code === "dependency-not-merged") return `waits for ${dependency}`;
    if (reason.code === "dependency-abandoned") return `depends on abandoned ${dependency}`;
  }
  return CODE_WORDS[reason.code];
}

/** One line per status reason: its detail when present, else the code in words. */
export function statusLine(
  reasons: readonly StatusReason[],
  names: ReadonlyMap<ChangeId, string> = new Map(),
): string[] {
  return reasons.map((reason) => reasonLine(reason, names));
}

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
