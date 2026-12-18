import { formatReference, type Reference } from "@livespec/references";
import { referencedItems } from "./related.ts";
import type { ChatEntryView } from "./views.ts";

const isForge = (ref: Reference): boolean => ref.kind === "issue" || ref.kind === "pull-request";

/**
 * The livespec references to re-resolve when items change: each reference of the loaded messages
 * once (the panel "In this conversation" shows every one as a chip, so each is mounted). Forge
 * references are left out: livespec events never refresh them.
 */
export function refreshableRefs(entries: readonly ChatEntryView[]): readonly string[] {
  return referencedItems(entries).flatMap((group) =>
    group.items.filter((i) => !isForge(i.reference)).map((i) => formatReference(i.reference)),
  );
}
