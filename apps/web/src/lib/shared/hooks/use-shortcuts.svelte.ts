import { createContext, untrack } from "svelte";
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
  /** Recomputed on every bind, unbind and scope change, so it follows bindings made in later effects. */
  #scopeMark = $state<string | undefined>(undefined);

  constructor() {
    $effect(() => {
      const onKeydown = (e: KeyboardEvent) => {
        if (this.#table.dispatch(e, this.#topScope)) e.preventDefault();
      };
      window.addEventListener("keydown", onKeydown);
      return () => window.removeEventListener("keydown", onKeydown);
    });
    $effect(() => {
      const mark = this.#scopeMark;
      if (mark === undefined) delete document.documentElement.dataset.shortcutsScope;
      else document.documentElement.dataset.shortcutsScope = mark;
    });
  }

  bind = (scope: string, spec: string, run: () => void): (() => void) => {
    const unbind = this.#table.add(scope, spec, run);
    this.#refreshScopeMark();
    return () => {
      unbind();
      this.#refreshScopeMark();
    };
  };

  setTopScope = (scope: string | null): void => {
    this.#topScope = scope;
    this.#refreshScopeMark();
  };

  #refreshScopeMark(): void {
    // Called from callers' effects (`bind`): reading `#topScope` there must not subscribe them.
    this.#scopeMark = untrack(() => this.#table.activeScopeMark(this.#topScope));
  }
}

export function useShortcuts(): Shortcuts {
  return new ShortcutsHook();
}
