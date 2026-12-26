import { forgeItemOf, formatReference, type Reference } from "@livespec/references";
import { useLiveRefresh, useVersionAtOpen, type LiveItem } from "#lib/features/dialogs/index.ts";
import { resolveForgeItem, resolveRef } from "../remote/references.remote.ts";

/**
 * Keeps the title and state of a chip current with the live item it is shown in. A forge chip reads
 * the stored copy again, not the forge.
 */
export function useChipRefresh(
  projectId: () => string,
  reference: () => Reference,
  item: LiveItem,
): void {
  const ref = () => formatReference(reference());
  const subject = () => `${projectId()}:${ref()}`;
  const query = $derived.by(() => {
    const forgeItem = forgeItemOf(reference());
    return forgeItem === undefined
      ? resolveRef({ projectId: projectId(), ref: ref() })
      : resolveForgeItem({ projectId: projectId(), ...forgeItem });
  });
  useLiveRefresh({
    subject,
    query: () => query,
    latest: item.latest,
    shown: useVersionAtOpen("reference", subject, () => query, item.version),
  });
}
