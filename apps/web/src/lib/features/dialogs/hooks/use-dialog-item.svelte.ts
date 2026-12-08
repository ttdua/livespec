import { isStale, type DialogRef, type ItemView } from "../domain.ts";
import { getItem, watchItem } from "../remote/item.remote.ts";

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
  readonly #query: ReturnType<typeof getItem>;
  readonly #live: ReturnType<typeof watchItem>;

  constructor(ref: () => DialogRef) {
    this.#ref = ref;
    this.#query = $derived(getItem(ref()));
    this.#live = $derived(watchItem(ref()));
  }

  get ready(): boolean {
    return this.#query.ready;
  }

  get item(): ItemView | null {
    return this.#query.current ?? null;
  }

  // `undefined` while the stream has not delivered its first version.
  get stale(): boolean {
    return isStale(this.#query.current?.version, this.#live.current);
  }

  reload = async (): Promise<void> => {
    await getItem(this.#ref()).refresh();
  };
}

export function useDialogItem(ref: () => DialogRef): DialogItem {
  return new DialogItemState(ref);
}
