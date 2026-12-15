import type { ChangeId } from "@livespec/contracts";
import type { Brief, ShapingOutcome } from "./shaping.ts";

/** Issue numbers covered per change by approved briefs: distinct, ascending; no empty entry. */
export function issuesByChange(
  entries: readonly { brief: Brief; outcome: ShapingOutcome }[],
): ReadonlyMap<ChangeId, readonly number[]> {
  const sets = new Map<ChangeId, Set<number>>();
  const add = (id: ChangeId, covers: readonly number[]) => {
    if (covers.length === 0) return;
    const set = sets.get(id) ?? new Set<number>();
    for (const n of covers) set.add(n);
    sets.set(id, set);
  };
  for (const { brief, outcome } of entries) {
    for (const created of outcome.created) {
      const entry = brief.changes[created.index];
      if (entry !== undefined) add(created.id, entry.covers);
    }
    const amended = new Set(outcome.amended.map((a) => a.id));
    for (const a of brief.amendments) if (amended.has(a.changeId)) add(a.changeId, a.covers);
  }
  return new Map([...sets].map(([id, set]) => [id, [...set].toSorted((a, b) => a - b)]));
}
