import type { PickerItem } from "../domain/picker-items.ts";
import { caretOffset, placeCaret, render, selectionOffsets, serialize } from "../editor-dom.ts";
import type { ComposerHook } from "./use-composer.svelte.ts";

export interface ComposerEditor {
  /** The editable element; bind it with `bind:this`. */
  node: HTMLElement | undefined;
  /** The user typed: the composer takes the text from the DOM. */
  readonly onInput: () => void;
  /** The caret may have moved without an edit. */
  readonly onCaret: () => void;
  readonly onKeydown: (e: KeyboardEvent) => void;
  /** Inserts `item` from the picker and focuses the editor. */
  readonly choose: (item: PickerItem) => void;
}

class ComposerEditorState implements ComposerEditor {
  readonly #composer: ComposerHook;
  node = $state<HTMLElement | undefined>();
  /** Where the caret goes the next time the editor is re-rendered from the composer's text. */
  #pendingCaret: number | undefined;

  constructor(composer: ComposerHook) {
    this.#composer = composer;
    $effect(() => this.#show(composer.text));
  }

  /** Rebuilds the DOM only when the text changed by other means: it is the source while the user types. */
  #show(text: string): void {
    const node = this.node;
    if (node === undefined || serialize(node) === text) return;
    render(node, text);
    if (this.#pendingCaret !== undefined || document.activeElement === node) {
      placeCaret(node, this.#pendingCaret ?? text.length);
    }
    this.#pendingCaret = undefined;
  }

  onInput = (): void => {
    if (this.node === undefined) return;
    this.#composer.edit(serialize(this.node), caretOffset(this.node));
  };

  onCaret = (): void => {
    if (this.node !== undefined) this.#composer.caret(caretOffset(this.node));
  };

  #insertLineBreak(node: HTMLElement): void {
    const { start, end } = selectionOffsets(node);
    const text = this.#composer.text;
    this.#pendingCaret = start + 1;
    this.#composer.edit(`${text.slice(0, start)}\n${text.slice(end)}`, start + 1);
  }

  /** A key the picker or a chip takes goes no further, so Esc does not reach the dialog. */
  onKeydown = (e: KeyboardEvent): void => {
    const node = this.node;
    if (node === undefined || e.isComposing) return;
    const taken = this.#composer.onKey(e.key, caretOffset(node));
    if (taken.handled) {
      e.preventDefault();
      e.stopPropagation();
      this.#pendingCaret = taken.cursor;
      return;
    }
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (e.shiftKey) this.#insertLineBreak(node);
    else node.closest("form")?.requestSubmit();
  };

  choose = (item: PickerItem): void => {
    this.#pendingCaret = this.#composer.choose(item);
    this.node?.focus();
  };
}

/** Keeps the editable element of the chat composer and `composer` in step. */
export function useComposerEditor(composer: ComposerHook): ComposerEditor {
  return new ComposerEditorState(composer);
}
