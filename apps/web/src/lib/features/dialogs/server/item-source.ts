import type { ItemView } from "../domain.ts";

/** Loads and watches the items of one dialog kind (`Dialog` prefix: references has its own `ItemSource`). */
export interface DialogItemSource {
  readonly kind: string;
  load(id: string): Promise<ItemView | null>;
  /** The item's version without loading it; `null` when the item is missing. */
  version?(id: string): Promise<string | null>;
  /** Calls `onChange` when the item changes; returns the unsubscribe. */
  watch(id: string, onChange: () => void): () => void;
}

export type DialogItemSources = ReadonlyMap<string, DialogItemSource>;
