import type { InputView } from "../domain.ts";
import { getSessionInputs } from "../remote/timelines.remote.ts";
import { useLiveRefresh, type LiveItem } from "./use-live-refresh.svelte.ts";
import { useVersionAtOpen } from "./use-version-at-open.svelte.ts";

export interface SessionInputs {
  /** In order; `undefined` until loaded. A failed refresh keeps the shown ones. */
  readonly inputs: readonly InputView[] | undefined;
  /** The Inputs could not be loaded and nothing is shown. */
  readonly failed: boolean;
}

class SessionInputsState implements SessionInputs {
  readonly #query: ReturnType<typeof getSessionInputs>;

  constructor(sessionId: () => string, item: LiveItem) {
    this.#query = $derived(getSessionInputs(sessionId()));
    const query = () => this.#query;
    useLiveRefresh({
      subject: sessionId,
      query,
      latest: item.latest,
      shown: useVersionAtOpen("inputs", sessionId, query, item.version),
    });
  }

  get inputs(): readonly InputView[] | undefined {
    return this.#query.current;
  }

  get failed(): boolean {
    return !this.#query.ready && this.#query.error !== undefined;
  }
}

/** The Inputs of a session, following its live dialog item. */
export function useSessionInputs(sessionId: () => string, item: LiveItem): SessionInputs {
  return new SessionInputsState(sessionId, item);
}
