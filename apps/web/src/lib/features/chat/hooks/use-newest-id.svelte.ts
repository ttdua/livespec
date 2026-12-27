import { untrack } from "svelte";
import { getNewestId } from "../remote/chat.remote.ts";

type NewestIdQuery = ReturnType<typeof getNewestId>;

export interface NewestId {
  /** The id of the chat's newest message; `undefined` while not wanted, not read, or without one. */
  readonly current: string | undefined;
  /** Reads the id again; does nothing while it is not wanted. */
  refresh(): Promise<void>;
}

class NewestIdState implements NewestId {
  readonly #query: NewestIdQuery | undefined;
  #current = $state<string | undefined>();

  constructor(id: () => string, wanted: () => boolean) {
    const isWanted = $derived(wanted());
    this.#query = $derived(isWanted ? getNewestId(id()) : undefined);
    $effect(() => {
      const query = this.#query;
      if (query === undefined) return undefined;
      untrack(() => this.#read(query)).catch(() => undefined);
      return () => {
        this.#current = undefined;
      };
    });
  }

  get current(): string | undefined {
    return this.#query === undefined ? undefined : this.#current;
  }

  refresh = async (): Promise<void> => {
    if (this.#query !== undefined) await this.#read(this.#query);
  };

  async #read(query: NewestIdQuery): Promise<void> {
    await query.refresh();
    if (query === this.#query) this.#current = query.current ?? undefined;
  }
}

/** The newest message of a chat whose newest page is not loaded: read each time `wanted` turns true. */
export function useNewestId(id: () => string, wanted: () => boolean): NewestId {
  return new NewestIdState(id, wanted);
}
