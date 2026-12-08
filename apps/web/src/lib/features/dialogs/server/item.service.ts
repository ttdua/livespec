import { formatDialogRef, type DialogRef, type ItemView } from "../domain.ts";
import { liveValue } from "#lib/server/live/live-value.ts";
import type { DialogItemSources } from "./item-source.ts";

/** The item for `ref`, or `null` when the kind is unknown or the item is missing. */
export async function loadItem(
  sources: DialogItemSources,
  ref: DialogRef,
): Promise<ItemView | null> {
  return (await sources.get(ref.kind)?.load(ref.id)) ?? null;
}

/** Item versions keyed by `formatDialogRef`; `null` for a missing item or unknown kind. */
export type StackVersions = Readonly<Record<string, string | null>>;

const sameVersions = (a: StackVersions, b: StackVersions): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([key, version]) => b[key] === version);

/**
 * Yields the versions of every ref now and whenever one changes, over one stream, so a stack of
 * dialogs holds a single live connection. Each distinct item is watched once.
 */
export function stackVersions(
  sources: DialogItemSources,
  refs: readonly DialogRef[],
  abort: AbortSignal,
): AsyncGenerator<StackVersions> {
  const distinct = [...new Map(refs.map((ref) => [formatDialogRef(ref), ref])).entries()];
  const read = async (): Promise<StackVersions> =>
    Object.fromEntries(
      await Promise.all(
        distinct.map(
          async ([key, ref]) => [key, (await loadItem(sources, ref))?.version ?? null] as const,
        ),
      ),
    );
  const subscribe = (onSignal: () => void): (() => void) => {
    const offs = distinct.map(
      ([, ref]) => sources.get(ref.kind)?.watch(ref.id, onSignal) ?? (() => {}),
    );
    return () => {
      for (const off of offs) off();
    };
  };
  return liveValue(read, subscribe, abort, sameVersions);
}
