import { clearDraft, getDraft, saveDraft } from "../remote/draft.remote.ts";

export interface DialogDraft<T> {
  /** The draft being edited; `undefined` when none exists. */
  readonly value: T | undefined;
  set(value: T): void;
  clear(): Promise<void>;
}

const SAVE_DEBOUNCE_MS = 500;

class DialogDraftState<T> implements DialogDraft<T> {
  readonly #key: () => string;
  readonly #stored: ReturnType<typeof getDraft>;
  #local = $state<{ key: string; value: T } | undefined>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #pending: { key: string; value: T } | undefined;

  constructor(key: () => string) {
    this.#key = key;
    this.#stored = $derived(getDraft(key()));
    // Teardown runs when the dialog unmounts on close: flush what the debounce still holds.
    $effect(() => () => this.#flush());
  }

  get value(): T | undefined {
    if (this.#local?.key === this.#key()) return this.#local.value;
    return (this.#stored.current ?? undefined) as T | undefined;
  }

  set = (value: T): void => {
    const entry = { key: this.#key(), value };
    this.#local = entry;
    this.#pending = entry;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#flush(), SAVE_DEBOUNCE_MS);
  };

  clear = async (): Promise<void> => {
    clearTimeout(this.#timer);
    this.#pending = undefined;
    const key = this.#key();
    this.#local = undefined;
    await clearDraft(key);
  };

  #flush(): void {
    clearTimeout(this.#timer);
    const pending = this.#pending;
    this.#pending = undefined;
    if (pending !== undefined) void saveDraft({ key: pending.key, value: pending.value });
  }
}

export function useDialogDraft<T>(key: () => string): DialogDraft<T> {
  return new DialogDraftState<T>(key);
}
