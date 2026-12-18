import {
  extractChips,
  parseReference,
  REFERENCE_KINDS,
  type Reference,
  type ReferenceKind,
} from "@livespec/references";
import type { ChatEntryView } from "./views.ts";

export type ReferencedItem = {
  readonly reference: Reference;
  readonly label?: string;
  /** `false` when the app built the reference (a change thread): it has no stored version to compare. */
  readonly tracked?: boolean;
};
export type ReferencedGroup = {
  readonly kind: ReferenceKind;
  readonly items: readonly ReferencedItem[];
};

/** References of one message: chips, widgets and the change of its thread. Shaping threads are not references. */
function referencesOf(entry: ChatEntryView): ReferencedItem[] {
  const { message } = entry;
  const found: ReferencedItem[] = extractChips(message.text).map((c) => ({
    reference: c.reference,
    label: c.label,
  }));
  for (const widget of message.widgets) {
    const parsed = parseReference(widget);
    if (parsed.ok) found.push({ reference: parsed.value });
  }
  if (message.thread?.kind === "change") {
    found.push({
      reference: { kind: "change", id: message.thread.id, version: 1 },
      tracked: false,
    });
  }
  return found;
}

/**
 * Every referenced item of the loaded messages once, grouped by kind (catalogue order), in order
 * of first appearance from the oldest message. `entries` are newest first.
 */
export function referencedItems(entries: readonly ChatEntryView[]): readonly ReferencedGroup[] {
  const seen = new Map<string, ReferencedItem>();
  for (const entry of entries.toReversed()) {
    for (const item of referencesOf(entry)) {
      const key = `${item.reference.kind}/${item.reference.id}`;
      const earlier = seen.get(key);
      const better =
        earlier !== undefined &&
        ((earlier.tracked === false && item.tracked !== false) ||
          (earlier.label === undefined && item.label !== undefined));
      if (earlier === undefined || better) {
        seen.set(key, item);
      }
    }
  }
  return REFERENCE_KINDS.flatMap((kind) => {
    const items = [...seen.values()].filter((i) => i.reference.kind === kind);
    return items.length === 0 ? [] : [{ kind, items }];
  });
}
