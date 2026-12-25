import { isOneOf } from "@livespec/contracts";
import {
  FORGE_ITEM_KINDS,
  forgeItemOf,
  formatReference,
  type ForgeItemRef,
  type Reference,
} from "@livespec/references";
import { referencedItems } from "./related.ts";
import type { ChatEntryView } from "./views.ts";

const isForge = (ref: Reference): boolean => isOneOf(FORGE_ITEM_KINDS, ref.kind);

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

/** Each issue and pull request the loaded messages show a chip or card of, once. */
export function shownForgeItems(entries: readonly ChatEntryView[]): readonly ForgeItemRef[] {
  return referencedItems(entries).flatMap((group) =>
    group.items.flatMap((i) => forgeItemOf(i.reference) ?? []),
  );
}
