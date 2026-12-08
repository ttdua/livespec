import type { DialogRef, ItemView } from "../domain.ts";
import { liveValue } from "#lib/server/live/live-value.ts";
import type { DialogItemSources } from "./item-source.ts";

/** The item for `ref`, or `null` when the kind is unknown or the item is missing. */
export async function loadItem(
  sources: DialogItemSources,
  ref: DialogRef,
): Promise<ItemView | null> {
  return (await sources.get(ref.kind)?.load(ref.id)) ?? null;
}

/** Yields the item's version now and after each change; `null` once it is gone or unknown. */
export function itemVersions(
  sources: DialogItemSources,
  ref: DialogRef,
  abort: AbortSignal,
): AsyncGenerator<string | null> {
  const source = sources.get(ref.kind);
  return liveValue(
    async () => (await loadItem(sources, ref))?.version ?? null,
    (onSignal) => source?.watch(ref.id, onSignal) ?? (() => {}),
    abort,
  );
}
