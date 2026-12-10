import type { ChangeId, DocId } from "@livespec/contracts";
import type { DeltaOp } from "../domain/records.ts";

/** One change's open delta: its operations and the items they concern, in `seq` order. */
export type OpenDelta = {
  readonly changeId: ChangeId;
  readonly ops: readonly DeltaOp[];
  readonly itemIds: readonly DocId[];
};

/** Groups ops already ordered by change id then `seq` into one delta per change. */
export function groupOpenDeltas(ops: readonly DeltaOp[]): OpenDelta[] {
  const byChange = new Map<ChangeId, DeltaOp[]>();
  for (const op of ops) {
    const group = byChange.get(op.changeId);
    if (group === undefined) byChange.set(op.changeId, [op]);
    else group.push(op);
  }
  return [...byChange].map(([changeId, group]) => ({
    changeId,
    ops: group,
    itemIds: group.map((o) => o.itemId),
  }));
}
