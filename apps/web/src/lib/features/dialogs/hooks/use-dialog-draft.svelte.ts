import type * as v from "valibot";
import { DraftBuffer, type DraftEntry } from "../domain.ts";
import { clearDraft, getDraft, saveDraft } from "../remote/draft.remote.ts";
import { readStoredDraft } from "../schemas/stored-draft.ts";

export interface DialogDraft<T> {
  /** The draft being edited; `undefined` when none exists. */
  readonly value: T | undefined;
  /** `false` until the stored draft has been read; before that `value` says nothing. */
  readonly ready: boolean;
  /** The last save was refused or failed; the edit stays in `value`. */
  readonly saveFailed: boolean;
  set(value: T): void;
  clear(): Promise<void>;
}

const SAVE_DEBOUNCE_MS = 500;

class DialogDraftState<T> implements DialogDraft<T> {
  readonly #key: () => string;
  readonly #schema: v.GenericSchema<unknown, T>;
  readonly #stored: ReturnType<typeof getDraft>;
  readonly #buffer = new DraftBuffer<T>();
  #local = $state<DraftEntry<T> | undefined>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #failed = $state(false);

  constructor(key: () => string, schema: v.GenericSchema<unknown, T>) {
    this.#key = key;
    this.#schema = schema;
    this.#stored = $derived(getDraft(key()));
    // Teardown runs when the dialog unmounts on close: flush what the debounce still holds.
    $effect(() => () => this.#flush());
  }

  get ready(): boolean {
    return this.#stored.ready;
  }

  get saveFailed(): boolean {
    return this.#failed;
  }

  get value(): T | undefined {
    if (this.#local?.key === this.#key()) return this.#local.value;
    return readStoredDraft(this.#schema, this.#stored.current);
  }

  set = (value: T): void => {
    const key = this.#key();
    this.#local = { key, value };
    // The key changed with a save still pending: save the old key's edit now.
    void this.#save(this.#buffer.set(key, value));
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#flush(), SAVE_DEBOUNCE_MS);
  };

  clear = async (): Promise<void> => {
    const key = this.#key();
    clearTimeout(this.#timer);
    const pending = this.#buffer.take();
    if (pending?.key !== key) void this.#save(pending);
    this.#local = undefined;
    await clearDraft(key);
  };

  #flush(): void {
    clearTimeout(this.#timer);
    void this.#save(this.#buffer.take());
  }

  async #save(entry: DraftEntry<T> | undefined): Promise<void> {
    if (entry === undefined) return;
    try {
      await saveDraft({ key: entry.key, value: entry.value });
      this.#failed = false;
    } catch {
      this.#failed = true;
    }
  }
}

/** `schema` validates the stored JSON; a value that fails it reads as no draft. */
export function useDialogDraft<T>(
  key: () => string,
  schema: v.GenericSchema<unknown, T>,
): DialogDraft<T> {
  return new DialogDraftState<T>(key, schema);
}
