import { forgeItemOf, formatReference, type Reference } from "@livespec/references";
import { untrack } from "svelte";
import { useLiveRefresh, useVersionAtOpen, type LiveItem } from "#lib/features/dialogs/index.ts";
import { createOncePerTask } from "../domain/once-per-task.ts";
import { resolveForgeItem, resolveRef } from "../remote/references.remote.ts";

/**
 * Chips of one query ask together. Without this a `query.batch` of kit sends one more, empty, request
 * for each repeat of its only query.
 */
const oncePerTask = createOncePerTask((next) => {
  setTimeout(next, 0);
});

/**
 * Keeps the title and state of a chip current with the live item it is shown in. A forge chip reads
 * the stored copy again, not the forge. Data the page already held at the mount is read again at
 * once, so it goes with the batch of the chips that load for the first time.
 */
export function useChipRefresh(
  projectId: () => string,
  reference: () => Reference,
  item: LiveItem,
): void {
  const ref = () => formatReference(reference());
  const subject = () => `${projectId()}:${ref()}`;
  /** Names the query: chips that differ only in the reference version of a forge item share one. */
  const queryKey = () => {
    const forgeItem = forgeItemOf(reference());
    return forgeItem === undefined
      ? subject()
      : `${projectId()}:${forgeItem.kind}/${forgeItem.number}`;
  };
  const query = $derived.by(() => {
    const forgeItem = forgeItemOf(reference());
    return forgeItem === undefined
      ? resolveRef({ projectId: projectId(), ref: ref() })
      : resolveForgeItem({ projectId: projectId(), ...forgeItem });
  });
  const held = untrack(() => query.ready);
  useLiveRefresh({
    subject,
    query: () => {
      const { ready, error } = query;
      return {
        ready,
        error,
        refresh: () => oncePerTask(queryKey(), () => query.refresh()),
      };
    },
    latest: () => {
      const latest = item.latest();
      return latest === undefined && held ? item.version() : latest;
    },
    shown: useVersionAtOpen("reference", subject, () => query, item.version),
  });
}
