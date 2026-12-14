import type { ChangeId, DocId } from "@livespec/contracts";
import { compareCodePoints, type ItemVersion } from "@livespec/durable-docs";
import type { HistoryEntry } from "./types.ts";

/** Newest first; ties by item id, then version descending. */
export function historyEntries(
  versions: readonly ItemVersion[],
  titles: ReadonlyMap<DocId, string>,
  names: ReadonlyMap<ChangeId, string>,
): HistoryEntry[] {
  return versions
    .toSorted(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() ||
        compareCodePoints(a.itemId, b.itemId) ||
        b.version - a.version,
    )
    .map((v) => ({
      itemId: v.itemId,
      itemTitle: titles.get(v.itemId) ?? v.itemId,
      version: v.version,
      changeName: names.get(v.changeId) ?? v.changeId,
      removed: v.removed,
      createdAt: v.createdAt.toISOString(),
    }));
}
