import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { firstReadsSettled, type FirstRead } from "../domain.ts";
import {
  getActivity,
  getSessionInputs,
  getThread,
  getTimeline,
} from "../remote/timelines.remote.ts";

export interface FirstReads {
  /**
   * What the dialog reads besides its item has arrived or failed, and stays so while it is read
   * again. Chips render only then, so those of the main and the related panel share one batch.
   */
  readonly ready: boolean;
}

/** The queries of the panels, read through the cache they share. */
function queriesOf({ kind, id }: DialogRef): readonly FirstRead[] {
  if (kind === "change") return [getTimeline({ kind, id })];
  if (kind === "shaping") return [getTimeline({ kind, id }), getThread({ shapingId: id })];
  if (kind === "session") return [getActivity({ sessionId: id }), getSessionInputs(id)];
  return [];
}

class FirstReadsState implements FirstReads {
  readonly #ready: boolean;

  constructor(ref: () => DialogRef) {
    const queries = $derived(queriesOf(ref()));
    this.#ready = $derived(firstReadsSettled(queries));
  }

  get ready(): boolean {
    return this.#ready;
  }
}

/**
 * The first reads of a dialog. A panel calls the hooks that follow these reads at its mount, not
 * once `ready`: a hook that finds its query answered reads it a second time.
 */
export function useFirstReads(ref: () => DialogRef): FirstReads {
  return new FirstReadsState(ref);
}
