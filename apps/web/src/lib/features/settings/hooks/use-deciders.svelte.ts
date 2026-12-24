import type { DeciderEntry } from "@livespec/decider-system-one";
import { tick } from "svelte";
import type { Attachment } from "svelte/attachments";
import {
  closed,
  EMPTY_PANEL,
  opened,
  rowAnswered,
  saveAnswered,
  type DeciderPanel,
} from "../domain/decider-panel.ts";
import {
  getDeciders,
  moveDecider,
  removeDecider,
  saveDecider,
  setDeciderStrategy,
  switchDecider,
} from "../remote/deciders.remote.ts";
import { deciderEntrySchema } from "../schemas/decider.schema.ts";
import { createEditorFocus } from "./editor-focus.ts";

/** A form of the section: `form` holds its fields and state, `attributes` go on the element. */
export type SectionForm<F, A> = { readonly form: F; readonly attributes: A };

type Keyed<R extends { for(key: string): unknown }> = ReturnType<R["for"]>;
type Enhanced<F extends { enhance(callback: never): unknown }> = ReturnType<F["enhance"]>;
type SectionFormOf<F extends { enhance(callback: never): unknown }> = SectionForm<F, Enhanced<F>>;

export type DeciderSaveForm = SectionFormOf<Keyed<typeof saveDecider>>;
export type DeciderRemoveForm = SectionFormOf<Keyed<typeof removeDecider>>;
export type DeciderSwitchForm = SectionFormOf<Keyed<typeof switchDecider>>;
export type DeciderMoveForm = SectionFormOf<Keyed<typeof moveDecider>>;
export type StrategySaveForm = SectionFormOf<typeof setDeciderStrategy>;

/** The open edit form of the section. */
export type DeciderEditor = {
  readonly key: string;
  readonly entry: DeciderEntry;
  readonly form: DeciderSaveForm;
};

/** Key of the add form; an edit form is keyed `edit:<id>:<opening>`. */
const ADD_KEY = "new";
const STRATEGY_KEY = "strategy";

interface Submitted {
  submit(): PromiseLike<boolean>;
  readonly result?: { readonly gone?: string | undefined } | undefined;
  readonly element: HTMLFormElement;
}

/**
 * Submits, reports whether the entry was gone, and resets a form whose change was stored. A gone
 * answer stored nothing, so the typed values stay.
 */
async function settle(form: Submitted, answered: (gone: string | undefined) => void) {
  if (!(await form.submit())) return;
  const gone = form.result?.gone;
  answered(gone);
  if (gone !== undefined) return;
  await tick();
  form.element.reset();
}

export interface Deciders {
  readonly listing: ReturnType<typeof getDeciders>;
  readonly strategy: StrategySaveForm;
  readonly add: DeciderSaveForm;
  readonly editor: DeciderEditor | undefined;
  /** The refusal of a row action on a removed entry. */
  readonly notice: string | undefined;
  /** Opens the edit form of `entry`; `trigger` gets the focus back when it closes. */
  readonly open: (entry: DeciderEntry, trigger: HTMLElement) => void;
  readonly close: () => void;
  readonly reveal: Attachment<HTMLElement>;
  /** Marks the section heading, focused when the entry's row is gone. */
  readonly heading: Attachment<HTMLElement>;
  remove(id: string): DeciderRemoveForm;
  toggle(id: string): DeciderSwitchForm;
  move(id: string): DeciderMoveForm;
}

class DecidersHook implements Deciders {
  #panel = $state.raw<DeciderPanel>(EMPTY_PANEL);
  readonly #focus = createEditorFocus();
  readonly reveal = this.#focus.reveal;
  readonly heading = this.#focus.fallback;

  get listing() {
    return getDeciders();
  }

  get strategy(): StrategySaveForm {
    const form = setDeciderStrategy;
    return {
      form,
      attributes: form.enhance((submitted) => settle(submitted, this.#saved(STRATEGY_KEY))),
    };
  }

  get add() {
    return this.#save(ADD_KEY);
  }

  get editor() {
    const editing = this.#panel.editing;
    return editing === undefined ? undefined : { ...editing, form: this.#save(editing.key) };
  }

  get notice() {
    return this.#panel.notice;
  }

  readonly open = (entry: DeciderEntry, trigger: HTMLElement): void => {
    this.#focus.opened(trigger);
    this.#panel = opened(this.#panel, entry);
  };

  readonly close = (): void => {
    this.#apply(closed(this.#panel));
  };

  /** Takes `panel`, giving the focus back when it closes the open form. */
  #apply(panel: DeciderPanel): void {
    const closes = this.#panel.editing !== undefined && panel.editing === undefined;
    this.#panel = panel;
    if (closes) this.#focus.closed();
  }

  readonly remove = (id: string): DeciderRemoveForm => {
    const form = removeDecider.for(id);
    return { form, attributes: form.enhance((s) => settle(s, this.#acted(id))) };
  };

  readonly toggle = (id: string): DeciderSwitchForm => {
    const form = switchDecider.for(id);
    return { form, attributes: form.enhance((s) => settle(s, this.#acted(id))) };
  };

  readonly move = (id: string): DeciderMoveForm => {
    const form = moveDecider.for(id);
    return { form, attributes: form.enhance((s) => settle(s, this.#acted(id))) };
  };

  #save(key: string): DeciderSaveForm {
    const form = saveDecider.for(key).preflight(deciderEntrySchema);
    return { form, attributes: form.enhance((s) => settle(s, this.#saved(key))) };
  }

  #saved(key: string) {
    return (gone: string | undefined): void => {
      this.#apply(saveAnswered(this.#panel, key, gone));
    };
  }

  #acted(id: string) {
    return (gone: string | undefined): void => {
      this.#panel = rowAnswered(this.#panel, id, gone);
    };
  }
}

export function useDeciders(): Deciders {
  return new DecidersHook();
}
