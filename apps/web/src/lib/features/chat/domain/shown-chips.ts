import {
  extractChips,
  forgeItemOf,
  formatReference,
  type ForgeItemRef,
  type Reference,
} from "@livespec/references";
import { cardKind, widgetReferences } from "./cards.ts";
import { referencedItems } from "./related.ts";
import type { ChatEntryView } from "./views.ts";

/** What a chip or card reads: a livespec reference in its text form, or a forge item. */
export type ShownChip = { readonly ref: string } | { readonly item: ForgeItemRef };

const changeReference = (id: string): Reference => ({ kind: "change", id, version: 1 });

function referencesOf(
  { message, routing }: ChatEntryView,
  hasCard: (changeId: string) => boolean,
): readonly Reference[] {
  const widgets = widgetReferences(message.widgets).filter(
    (widget) => !(cardKind(widget) === "change" && hasCard(widget.id)),
  );
  const routed = message.author === "user" ? routing?.current.changeId : undefined;
  return [
    ...extractChips(message.text).map((chip) => chip.reference),
    ...widgets,
    ...(message.thread?.kind === "change" ? [changeReference(message.thread.id)] : []),
    ...(routed === undefined ? [] : [changeReference(routed)]),
  ];
}

/**
 * What the chips and cards of `entries` and of the panel "In this conversation" read, each once,
 * under a key that is equal for equal reads. A change widget that `hasCard` shows as a Change card
 * reads nothing of its own.
 */
export function shownChips(
  entries: readonly ChatEntryView[],
  hasCard: (changeId: string) => boolean,
): ReadonlyMap<string, ShownChip> {
  const inPanel = referencedItems(entries).flatMap((group) =>
    group.items.map((item) => item.reference),
  );
  return new Map(
    [...entries.flatMap((entry) => referencesOf(entry, hasCard)), ...inPanel].map(
      (reference): [string, ShownChip] => {
        const item = forgeItemOf(reference);
        return item === undefined
          ? [formatReference(reference), { ref: formatReference(reference) }]
          : [`${item.kind}/${item.number}`, { item }];
      },
    ),
  );
}
