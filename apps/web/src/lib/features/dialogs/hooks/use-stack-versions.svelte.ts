import {
  chunkRefs,
  formatDialogRef,
  MAX_WATCHED_DIALOGS,
  type DialogRef,
  type DialogStack,
} from "../domain.ts";
import { watchItems } from "../remote/item.remote.ts";

export interface StackVersions {
  /** Latest version of `ref`; `null` once gone, `undefined` until known. */
  of(ref: DialogRef): string | null | undefined;
}

class StackVersionsState implements StackVersions {
  readonly #live: ReturnType<typeof watchItems>[];
  readonly #versions: Readonly<Record<string, string | null>>;

  constructor(stack: () => DialogStack) {
    // One stream per chunk of 32: a stack up to 32 deep holds one, an empty stack none.
    this.#live = $derived(
      chunkRefs(stack(), MAX_WATCHED_DIALOGS).map((chunk) => watchItems([...chunk])),
    );
    this.#versions = $derived(
      Object.fromEntries(this.#live.flatMap((live) => Object.entries(live.current ?? {}))),
    );
  }

  of = (ref: DialogRef): string | null | undefined => this.#versions[formatDialogRef(ref)];
}

/** Watches every dialog of the stack over one live stream per chunk of 32 dialogs. */
export function useStackVersions(stack: () => DialogStack): StackVersions {
  return new StackVersionsState(stack);
}
