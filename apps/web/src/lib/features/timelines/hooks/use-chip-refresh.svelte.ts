import { formatReference, type Reference } from "@livespec/references";
import { resolveRef } from "#lib/features/references/index.ts";
import { useLiveRefresh, type LiveItem } from "./use-live-refresh.svelte.ts";
import { useVersionAtOpen } from "./use-version-at-open.svelte.ts";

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
