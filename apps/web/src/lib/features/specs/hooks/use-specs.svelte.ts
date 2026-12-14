import { getSpecs, watchSpecs } from "../remote/specs.remote.ts";
import { viewIsStale } from "../domain/refresh.ts";
import type { SpecsView } from "../domain.ts";

export interface SpecsHook {
  /** Resolves with the view; rejects with the 404 of an unknown project. */
  loaded(): Promise<SpecsView>;
}

/** Refreshes the query when its view was read at a different docs version than `live`. */
async function refreshIfStale(query: ReturnType<typeof getSpecs>, live: string): Promise<void> {
  try {
    const view = await query;
    if (viewIsStale(view.version, live)) await query.refresh();
  } catch {
    // An unknown project rejects `loaded()` already; nothing to refresh.
  }
}

class SpecsState implements SpecsHook {
  readonly #view: ReturnType<typeof getSpecs>;
  readonly #live: ReturnType<typeof watchSpecs>;

  constructor(id: () => string) {
    this.#view = $derived(getSpecs(id()));
    this.#live = $derived(watchSpecs(id()));
    $effect(() => {
      const live = this.#live.current;
      if (live === undefined) return;
      void refreshIfStale(getSpecs(id()), live);
    });
  }

  loaded = (): Promise<SpecsView> => this.#view;
}

export function useSpecs(id: () => string): SpecsHook {
  return new SpecsState(id);
}
