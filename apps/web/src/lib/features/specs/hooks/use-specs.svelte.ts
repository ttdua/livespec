import { getSpecs, watchSpecs } from "../remote/specs.remote.ts";
import type { SpecsView } from "../domain.ts";

export interface SpecsHook {
  /** Resolves with the view; rejects with the 404 of an unknown project. */
  loaded(): Promise<SpecsView>;
}

class SpecsState implements SpecsHook {
  readonly #view: ReturnType<typeof getSpecs>;
  readonly #live: ReturnType<typeof watchSpecs>;
  #seen: string | undefined;

  constructor(id: () => string) {
    this.#view = $derived(getSpecs(id()));
    this.#live = $derived(watchSpecs(id()));
    $effect(() => {
      const version = this.#live.current;
      if (version === undefined) return;
      const previous = this.#seen;
      this.#seen = version;
      if (previous !== undefined && previous !== version) void getSpecs(id()).refresh();
    });
  }

  loaded = (): Promise<SpecsView> => this.#view;
}

export function useSpecs(id: () => string): SpecsHook {
  return new SpecsState(id);
}
