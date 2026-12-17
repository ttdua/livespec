import { createContext } from "svelte";
import { getShortcuts } from "#lib/shared/hooks/use-shortcuts.svelte.ts";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import {
  closeAbove,
  formatDialogRef,
  openDialog,
  openOrReturn,
  planClose,
  stackFromUrl,
  stackToUrl,
  type DialogRef,
  type DialogStack,
} from "../domain.ts";

export interface DialogStackHook {
  readonly stack: DialogStack;
  open(ref: DialogRef): void;
  /** Opens `ref`, or returns to it (closing the dialogs above) when already in the stack. */
  openOrReturn(ref: DialogRef): void;
  closeTop(): void;
  /** Closes everything above `index`; `-1` closes all. */
  closeAbove(index: number): void;
}

export const [getDialogStack, setDialogStack] = createContext<DialogStackHook>();

// Kit 3 types `page.url` with a read-only `searchParams`; the codec wants a plain `URL`.
const currentUrl = (): URL => new URL(page.url.href);

class DialogStackState implements DialogStackHook {
  readonly stack = $derived(stackFromUrl(currentUrl()));
  /**
   * Dialogs this tab pushed onto history directly below and including the current entry. Each
   * push stores the count in its entry's state, so Back/Forward and other navigation carry the
   * right value; entries loaded from a URL or reached otherwise have none.
   */
  readonly #pushed = $derived(page.state.dialogsPushed ?? 0);

  constructor() {
    const shortcuts = getShortcuts();
    // The top dialog owns the dialog shortcut scope; none open leaves only `global`.
    $effect(() => {
      const top = this.stack.at(-1);
      shortcuts.setTopScope(top === undefined ? null : formatDialogRef(top));
      return () => shortcuts.setTopScope(null);
    });
  }

  open = (ref: DialogRef): void => {
    const next = openDialog(this.stack, ref);
    if (next === this.stack) return;
    void goto(stackToUrl(currentUrl(), next), {
      reset: false,
      state: { dialogsPushed: this.#pushed + 1 },
    });
  };

  openOrReturn = (ref: DialogRef): void => {
    const plan = openOrReturn(this.stack, ref);
    if (plan.kind === "close-above") this.closeAbove(plan.index);
    else if (plan.kind === "open") this.open(ref);
  };

  closeAbove = (index: number): void => {
    const plan = planClose(this.stack.length, index, this.#pushed);
    if (plan.kind === "back") {
      history.go(-plan.steps);
    } else if (plan.kind === "replace") {
      void goto(stackToUrl(currentUrl(), closeAbove(this.stack, index)), {
        replace: true,
        reset: false,
      });
    }
  };

  closeTop = (): void => this.closeAbove(this.stack.length - 2);
}

export function useDialogStack(): DialogStackHook {
  return new DialogStackState();
}
