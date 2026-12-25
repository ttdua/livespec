import type { Attachment } from "svelte/attachments";
import { startRows, withoutRow, withRow, type FormRow } from "../domain/form-rows.ts";
import { createEditorFocus } from "./editor-focus.ts";

export interface FormRowList<T> {
  readonly rows: readonly FormRow<T>[];
  add(initial: T): void;
  /** Removes the row and gives the focus to the `adder`. */
  remove(index: number): void;
  /** Marks the button that adds a row. */
  readonly adder: Attachment<HTMLElement>;
  /** Brings an added row into view and focuses its first empty field. */
  reveal(row: FormRow<T>): Attachment<HTMLElement>;
}

class FormRowListState<T> implements FormRowList<T> {
  #list = $state.raw(startRows<T>([]));
  readonly #focus = createEditorFocus();
  readonly adder = this.#focus.fallback;

  constructor(stored: readonly T[]) {
    this.#list = startRows(stored);
  }

  get rows() {
    return this.#list.rows;
  }

  add = (initial: T): void => {
    this.#list = withRow(this.#list, initial);
  };

  remove = (index: number): void => {
    this.#list = withoutRow(this.#list, index);
    this.#focus.closed();
  };

  reveal =
    (row: FormRow<T>): Attachment<HTMLElement> =>
    (node) => {
      if (!row.added) return;
      node.scrollIntoView({ block: "nearest" });
      const inputs = [...node.querySelectorAll("input")];
      (inputs.find((input) => input.value === "") ?? inputs[0])?.focus();
    };
}

/** The rows of a repeated form part, starting with the `stored` ones. */
export function useFormRows<T>(stored: readonly T[]): FormRowList<T> {
  return new FormRowListState(stored);
}
