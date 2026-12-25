import type { Attachment } from "svelte/attachments";
import type { ModelView } from "../settings.types.ts";
import { createEditorFocus } from "./editor-focus.ts";

export interface OpenModel {
  /** The model as it was when its form was opened, or `null` while no form is open. */
  readonly model: ModelView | null;
  /** Opens the form of `model`; `trigger` gets the focus back when it closes. */
  open(model: ModelView, trigger: HTMLElement): void;
  /** Closes the form; with `model`, only when that opening is still the open one. */
  close(model?: ModelView): void;
  readonly reveal: Attachment<HTMLElement>;
  /** Marks the section heading, focused when the model's row is gone. */
  readonly heading: Attachment<HTMLElement>;
}

class OpenModelState implements OpenModel {
  #model = $state.raw<ModelView | null>(null);
  readonly #focus = createEditorFocus();
  readonly reveal = this.#focus.reveal;
  readonly heading = this.#focus.fallback;

  get model() {
    return this.#model;
  }

  open = (model: ModelView, trigger: HTMLElement): void => {
    this.#focus.opened(trigger);
    this.#model = { ...model };
  };

  close = (model?: ModelView): void => {
    if (this.#model === null || (model !== undefined && model !== this.#model)) return;
    this.#model = null;
    this.#focus.closed();
  };
}

export function useOpenModel(): OpenModel {
  return new OpenModelState();
}
