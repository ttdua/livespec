import type { Attachment } from "svelte/attachments";
import type { ModelView } from "../settings.types.ts";

export interface OpenModel {
  /** The model as it was when its form was opened, or `null` while no form is open. */
  readonly model: ModelView | null;
  open(model: ModelView): void;
  /** Closes the form; with `model`, only when that opening is still the open one. */
  close(model?: ModelView): void;
  /** Brings a newly opened form into view and focuses its first control. */
  readonly reveal: Attachment<HTMLElement>;
}

class OpenModelState implements OpenModel {
  #model = $state.raw<ModelView | null>(null);

  get model() {
    return this.#model;
  }

  open = (model: ModelView): void => {
    this.#model = { ...model };
  };

  close = (model?: ModelView): void => {
    if (model === undefined || model === this.#model) this.#model = null;
  };

  reveal: Attachment<HTMLElement> = (node) => {
    node.scrollIntoView({ block: "nearest" });
    node.querySelector<HTMLElement>("input:not([type=hidden])")?.focus();
  };
}

export function useOpenModel(): OpenModel {
  return new OpenModelState();
}
