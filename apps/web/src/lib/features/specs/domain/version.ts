import {
  compareCodePoints,
  type DocItem,
  type OpenDelta,
  type SpecLock,
} from "@livespec/durable-docs";

/** A stable, order-independent digest of what the Specs view shows (living, locks, open ops). */
export function specsVersion(
  living: readonly DocItem[],
  locks: readonly SpecLock[],
  open: readonly OpenDelta[],
): string {
  const parts = [
    ...living.map((i) => `i:${i.id}@${i.version}`),
    ...locks.map((l) => `l:${l.key}|${l.scope}|${l.changeId}`),
    ...open.flatMap((d) => d.ops.map((o) => `o:${o.changeId}|${o.itemId}|${o.op}|${o.seq}`)),
  ];
  return parts.toSorted(compareCodePoints).join("\n");
}
