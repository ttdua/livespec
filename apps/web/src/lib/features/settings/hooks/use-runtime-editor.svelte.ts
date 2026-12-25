import type { Attachment } from "svelte/attachments";
import { selectorAfterRemount } from "./editor-focus.ts";
import type { Runtimes } from "./use-runtimes.svelte.ts";

export interface RuntimeEditor {
  /** The key of the open edit form, or `null` while the disclosure is closed. */
  readonly opening: string | null;
  toggle(open: boolean): void;
  /**
   * Replaces the form of `opening` by a new one, which starts from the stored values; does nothing
   * once that opening is closed.
   */
  readonly saved: (opening: string) => void;
  /** Marks the element that holds the form. */
  readonly holder: Attachment<HTMLElement>;
  /** Gives a replaced form's focus to the same control of the new one. */
  readonly restore: Attachment<HTMLElement>;
}

class RuntimeEditorState implements RuntimeEditor {
  #opening = $state<string | null>(null);
  #holder: HTMLElement | undefined;
  #refocus: string | null = null;
  readonly #next: () => string;

  constructor(next: () => string) {
    this.#next = next;
  }

  get opening() {
    return this.#opening;
  }

  toggle = (open: boolean): void => {
    this.#opening = open ? this.#next() : null;
  };

  saved = (opening: string): void => {
    if (this.#opening !== opening) return;
    const active = document.activeElement;
    this.#refocus = selectorAfterRemount({
      inForm: this.#holder?.contains(active) ?? false,
      name: active?.getAttribute("name") ?? null,
      lost: active === null || active === document.body,
    });
    this.#opening = this.#next();
  };

  holder: Attachment<HTMLElement> = (node) => {
    this.#holder = node;
  };

  restore: Attachment<HTMLElement> = (node) => {
    if (this.#refocus !== null) node.querySelector<HTMLElement>(this.#refocus)?.focus();
    this.#refocus = null;
  };
}

export function useRuntimeEditor(runtimes: Runtimes, agentId: () => string): RuntimeEditor {
  return new RuntimeEditorState(() => runtimes.opening(agentId()));
}
