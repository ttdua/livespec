import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { shownSubject, type FirstRead } from "../domain.ts";
import {
  getActivity,
  getSessionInputs,
  getThread,
  getTimeline,
} from "../remote/timelines.remote.ts";

export interface FirstReads {
  /**
   * What the dialog reads besides its item has arrived or failed. Chips render only then, so those
   * of the main and the related panel share one batch.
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
  #shown: string | undefined;

  constructor(ref: () => DialogRef) {
    const subject = $derived(`${ref().kind}:${ref().id}`);
    const queries = $derived(queriesOf(ref()));
    this.#ready = $derived.by(() => {
      this.#shown = shownSubject(this.#shown, subject, queries);
      return this.#shown === subject;
    });
  }

  get ready(): boolean {
    return this.#ready;
  }
}

export function useFirstReads(ref: () => DialogRef): FirstReads {
  return new FirstReadsState(ref);
}
