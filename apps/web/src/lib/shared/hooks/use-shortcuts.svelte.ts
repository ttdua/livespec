import { createContext } from "svelte";
import { ShortcutTable } from "#lib/shared/utils/shortcuts.ts";

export interface Shortcuts {
  /** Registers `spec` in `scope`; returns the unbind function. Throws on a duplicate in the scope. */
  bind(scope: string, spec: string, run: () => void): () => void;
  /** Sets the dialog scope that is active next to `global`; `null` leaves only `global`. */
  setTopScope(scope: string | null): void;
}

export const [getShortcuts, setShortcuts] = createContext<Shortcuts>();

class ShortcutsHook implements Shortcuts {
  readonly #table = new ShortcutTable(
    typeof navigator !== "undefined" && /mac/i.test(navigator.platform),
  );
  #topScope = $state<string | null>(null);

  constructor() {
    $effect(() => {
      const onKeydown = (e: KeyboardEvent) => {
        if (this.#table.dispatch(e, this.#topScope)) e.preventDefault();
      };
      window.addEventListener("keydown", onKeydown);
      return () => window.removeEventListener("keydown", onKeydown);
    });
  }

  bind = (scope: string, spec: string, run: () => void): (() => void) =>
    this.#table.add(scope, spec, run);

  setTopScope = (scope: string | null): void => {
    this.#topScope = scope;
  };
}

export function useShortcuts(): Shortcuts {
  return new ShortcutsHook();
}
