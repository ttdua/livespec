import { PRIORITIES, type ChangeId } from "@livespec/contracts";
import type { Change } from "./change.ts";

/** Started, open, not paused changes by priority, then start time, then id. */
export function slotOrder(changes: readonly Change[]): readonly ChangeId[] {
  const active = changes.flatMap((c) =>
    c.state.stage === "started" && !c.state.paused
      ? [{ id: c.id, rank: PRIORITIES.indexOf(c.priority), at: c.state.startedAt.getTime() }]
      : [],
  );
  return active
    .toSorted((a, b) => a.rank - b.rank || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((c) => c.id);
}
