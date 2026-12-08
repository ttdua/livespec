import { createContext } from "svelte";
import { getShortcuts } from "#lib/shared/hooks/use-shortcuts.svelte.ts";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import {
  closeAbove,
  formatDialogRef,
  openDialog,
  planClose,
  stackFromUrl,
  stackToUrl,
  type DialogRef,
  type DialogStack,
} from "../domain.ts";

export interface DialogStackHook {
  readonly stack: DialogStack;
  open(ref: DialogRef): void;
  closeTop(): void;
  /** Closes everything above `index`; `-1` closes all. */
  closeAbove(index: number): void;
}

export const [getDialogStack, setDialogStack] = createContext<DialogStackHook>();

// Kit 3 types `page.url` with a read-only `searchParams`; the codec wants a plain `URL`.
const currentUrl = (): URL => new URL(page.url.href);

class DialogStackState implements DialogStackHook {
  readonly stack = $derived(stackFromUrl(currentUrl()));
  /** Dialogs pushed onto history by this tab and still on it. */
  #pushed = $state(0);
  /** Stack length last seen; lets `popstate` count the dialogs a back/forward removed. */
  #seen = 0;
  #selfPop = false;

  constructor() {
    const shortcuts = getShortcuts();
    // The top dialog owns the dialog shortcut scope; none open leaves only `global`.
    $effect(() => {
      const top = this.stack.at(-1);
      shortcuts.setTopScope(top === undefined ? null : formatDialogRef(top));
      return () => shortcuts.setTopScope(null);
    });
    // Hydration marker: e2e tests wait for it before calling remote functions from the page.
    $effect(() => {
      document.documentElement.dataset.hydrated = "";
    });
    $effect(() => {
      this.#seen = this.stack.length;
    });
    $effect(() => {
      const onPopstate = () => {
        const length = stackFromUrl(new URL(location.href)).length;
        // Our own `history.go` already lowered `#pushed`.
        if (!this.#selfPop) this.#pushed = Math.max(0, this.#pushed - (this.#seen - length));
        this.#selfPop = false;
        this.#seen = length;
      };
      window.addEventListener("popstate", onPopstate);
      return () => window.removeEventListener("popstate", onPopstate);
    });
  }

  open = (ref: DialogRef): void => {
    const next = openDialog(this.stack, ref);
    if (next === this.stack) return;
    void goto(stackToUrl(currentUrl(), next), { reset: false });
    this.#pushed++;
  };

  closeAbove = (index: number): void => {
    const plan = planClose(this.stack.length, index, this.#pushed);
    if (plan.kind === "back") {
      this.#selfPop = true;
      this.#pushed -= plan.steps;
      history.go(-plan.steps);
    } else if (plan.kind === "replace") {
      void goto(stackToUrl(currentUrl(), closeAbove(this.stack, index)), {
        replace: true,
        reset: false,
      });
      this.#pushed = 0;
    }
  };

  closeTop = (): void => this.closeAbove(this.stack.length - 2);
}

export function useDialogStack(): DialogStackHook {
  return new DialogStackState();
}
