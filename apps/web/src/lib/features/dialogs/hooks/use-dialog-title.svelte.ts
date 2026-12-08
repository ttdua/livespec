import type { DialogRef } from "../domain.ts";
import { getItem } from "../remote/item.remote.ts";

export interface DialogTitle {
  /** The item's title; the id while loading or when the item is missing. */
  readonly text: string;
}

class DialogTitleState implements DialogTitle {
  readonly #ref: () => DialogRef;
  // Same query key as the frame's `getItem`, so the request is shared, not repeated.
  readonly #query: ReturnType<typeof getItem>;

  constructor(ref: () => DialogRef) {
    this.#ref = ref;
    this.#query = $derived(getItem(ref()));
  }

  get text(): string {
    return this.#query.current?.title ?? this.#ref().id;
  }
}

export function useDialogTitle(ref: () => DialogRef): DialogTitle {
  return new DialogTitleState(ref);
}
