import { isStale, type DialogRef, type ItemView } from "../domain.ts";
import { getItem } from "../remote/item.remote.ts";

export interface DialogItem {
  /** `false` until the item has loaded for the first time. */
  readonly ready: boolean;
  /** `null` when the kind is unknown or the item is gone. */
  readonly item: ItemView | null;
  /** The live version differs from the rendered one. */
  readonly stale: boolean;
  reload(): Promise<void>;
}

class DialogItemState implements DialogItem {
  readonly #ref: () => DialogRef;
  readonly #latest: () => string | null | undefined;
  readonly #query: ReturnType<typeof getItem>;

  constructor(ref: () => DialogRef, latest: () => string | null | undefined) {
    this.#ref = ref;
    this.#latest = latest;
    this.#query = $derived(getItem(ref()));
  }

  get ready(): boolean {
    return this.#query.ready;
  }

  get item(): ItemView | null {
    return this.#query.current ?? null;
  }

  // `latest` is `undefined` while the stream has not delivered the item's first version.
  get stale(): boolean {
    return isStale(this.#query.current?.version, this.#latest());
  }

  reload = async (): Promise<void> => {
    await getItem(this.#ref()).refresh();
  };
}

/** `latest` is the item's live version, from the stack's `useStackVersions`. */
export function useDialogItem(
  ref: () => DialogRef,
  latest: () => string | null | undefined,
): DialogItem {
  return new DialogItemState(ref, latest);
}
