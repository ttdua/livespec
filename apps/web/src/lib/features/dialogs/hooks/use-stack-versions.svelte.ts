import {
  formatDialogRef,
  MAX_WATCHED_DIALOGS,
  watchedRefs,
  type DialogRef,
  type DialogStack,
} from "../domain.ts";
import { watchItems } from "../remote/item.remote.ts";

export interface StackVersions {
  /** Latest version of `ref`; `null` once gone, `undefined` until known or when not watched. */
  of(ref: DialogRef): string | null | undefined;
}

class StackVersionsState implements StackVersions {
  readonly #live: ReturnType<typeof watchItems> | undefined;

  constructor(stack: () => DialogStack) {
    const refs = $derived(watchedRefs(stack(), MAX_WATCHED_DIALOGS));
    // No dialogs, no stream.
    this.#live = $derived(refs.length === 0 ? undefined : watchItems([...refs]));
  }

  of = (ref: DialogRef): string | null | undefined => this.#live?.current?.[formatDialogRef(ref)];
}

/** Watches every dialog of the stack over one live stream. */
export function useStackVersions(stack: () => DialogStack): StackVersions {
  return new StackVersionsState(stack);
}
