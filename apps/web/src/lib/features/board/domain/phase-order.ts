import type { ChangeRow } from "@livespec/changes";
import type { PinnedFlow } from "@livespec/packs";

export type { PinnedFlow } from "@livespec/packs";

type OpenStarted = Extract<ChangeRow["state"], { stage: "started" }>;

/** States of the open started rows. */
function openStarted(rows: readonly ChangeRow[]): readonly OpenStarted[] {
  return rows.flatMap((r) => (r.state.stage === "started" ? [r.state] : []));
}

/** Distinct pinned pack version ids of the open started rows, in first-seen order. */
export function pinnedVersionIds(rows: readonly ChangeRow[]): readonly string[] {
  return [...new Set(openStarted(rows).map((s) => s.pin.versionId))];
}

/** Title-cases the parts of a phase id split on `-` and `_`: `review-1` is `Review 1`. */
export function phaseLabel(id: string): string {
  const parts = id.split(/[-_]+/).filter((part) => part !== "");
  if (parts.length === 0) return id;
  return parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

/** Inserts each id of `older` not yet in `order`, right after its predecessor in that flow. */
function mergeOlder(order: string[], older: readonly string[]): void {
  let anchor: string | undefined;
  for (const id of older) {
    if (!order.includes(id)) {
      const at = anchor === undefined ? 0 : order.indexOf(anchor) + 1;
      order.splice(at, 0, id);
    }
    anchor = id;
  }
}

/**
 * Phase ids of the open started rows in flow order. The newest readable pinned version sets the
 * order; ids only in older versions keep their place; ids of unreadable versions go last.
 */
export function phaseOrder(
  rows: readonly ChangeRow[],
  flows: readonly PinnedFlow[],
): readonly string[] {
  const open = openStarted(rows);
  const pinned = new Set(pinnedVersionIds(rows));
  const readable = flows.filter((f) => pinned.has(f.id)).toSorted((a, b) => b.number - a.number);
  const [newest, ...older] = readable;
  const order: string[] = newest === undefined ? [] : [...newest.phaseIds];
  for (const flow of older) mergeOlder(order, flow.phaseIds);
  const unplaced = open
    .map((s) => s.phase.phaseId)
    .filter((id) => !order.includes(id))
    .toSorted();
  return [...order, ...new Set(unplaced)];
}
