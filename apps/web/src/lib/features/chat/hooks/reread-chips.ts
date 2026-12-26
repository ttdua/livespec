import { untrack } from "svelte";
import { resolveForgeItem, resolveRef } from "#lib/features/references/index.ts";
import { shownChips, type ShownChip } from "../domain/shown-chips.ts";
import type { ChatEntryView } from "../domain/views.ts";
import { getRelated } from "../remote/chat.remote.ts";

const queryOf = (projectId: string, chip: ShownChip) =>
  "ref" in chip
    ? resolveRef({ projectId, ref: chip.ref })
    : resolveForgeItem({ projectId, ...chip.item });

/**
 * Reads again the cached chips and forge copies that `joining` shows and `shown` does not: a cached
 * value can be older than its item, because live changes read only what is shown. Call it before
 * `joining` renders; a chip that is not cached is read once either way. The reads go out in one
 * batch each and do not read the forge.
 */
export function rereadChips(
  projectId: string,
  joining: readonly ChatEntryView[],
  shown: readonly ChatEntryView[],
): void {
  untrack(() => {
    const changes = getRelated(projectId).current?.changes ?? {};
    const hasCard = (changeId: string): boolean => Object.hasOwn(changes, changeId);
    const before = shownChips(shown, hasCard);
    for (const [key, chip] of shownChips(joining, hasCard)) {
      if (before.has(key)) continue;
      const query = queryOf(projectId, chip);
      if (query.ready) query.refresh().catch(() => undefined);
    }
  });
}
