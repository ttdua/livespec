import { formatReference, type Reference } from "@livespec/references";
import { useLiveRefresh, useVersionAtOpen, type LiveItem } from "#lib/features/dialogs/index.ts";
import { resolveRef } from "../remote/references.remote.ts";

/** Keeps the title and state of a livespec chip current with the live item it is shown in. */
export function useChipRefresh(
  projectId: () => string,
  reference: () => Reference,
  item: LiveItem,
): void {
  const ref = () => formatReference(reference());
  const subject = () => `${projectId()}:${ref()}`;
  const query = $derived(resolveRef({ projectId: projectId(), ref: ref() }));
  useLiveRefresh({
    subject,
    query: () => query,
    latest: item.latest,
    shown: useVersionAtOpen("reference", subject, () => query, item.version),
  });
}
