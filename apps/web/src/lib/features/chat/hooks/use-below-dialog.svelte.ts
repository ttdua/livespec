import { getDialogStack, getItem } from "#lib/features/dialogs/index.ts";
import type { BelowDialog } from "./use-composer.svelte.ts";

export interface BelowDialogHook {
  /** The dialog the chat of `projectId` sits on; `undefined` when it is the bottom of the stack. */
  readonly below: BelowDialog;
}

class BelowDialogState implements BelowDialogHook {
  readonly #chatId: () => string;
  readonly #stack = getDialogStack();

  constructor(chatId: () => string) {
    this.#chatId = chatId;
  }

  get below(): BelowDialog {
    const { stack } = this.#stack;
    const at = stack.findLastIndex((r) => r.kind === "chat" && r.id === this.#chatId());
    const ref = at > 0 ? stack[at - 1] : undefined;
    if (ref === undefined) return undefined;
    const item = getItem(ref);
    if (!item.ready) return "loading";
    if (item.current === null) return undefined;
    const { title, itemVersion } = item.current;
    return { ref, title, ...(itemVersion === undefined ? {} : { itemVersion }) };
  }
}

/** The dialog under the chat, with its title, for the composer's prefill. */
export function useBelowDialog(chatId: () => string): BelowDialogHook {
  return new BelowDialogState(chatId);
}
