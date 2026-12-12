import { isRecord } from "@livespec/contracts";
import { useDialogDraft } from "#lib/features/dialogs/index.ts";

export type FixtureOption = "A" | "B";
export type FixtureDraft = { option: FixtureOption | null; notes: string };

export interface FixtureAnswer {
  readonly option: FixtureOption | null;
  readonly notes: string;
  setOption(option: FixtureOption | null): void;
  setNotes(notes: string): void;
  /** Clears the stored draft and the form. */
  submit(): Promise<void>;
}

const isFixtureDraft = (value: unknown): value is FixtureDraft =>
  isRecord(value) &&
  (value.option === null || value.option === "A" || value.option === "B") &&
  typeof value.notes === "string";

const EMPTY: FixtureDraft = { option: null, notes: "" };

class FixtureAnswerState implements FixtureAnswer {
  readonly #draft;

  constructor(key: () => string) {
    this.#draft = useDialogDraft(key, isFixtureDraft);
  }

  get option(): FixtureOption | null {
    return (this.#draft.value ?? EMPTY).option;
  }

  get notes(): string {
    return (this.#draft.value ?? EMPTY).notes;
  }

  setOption = (option: FixtureOption | null): void =>
    this.#draft.set({ option, notes: this.notes });

  setNotes = (notes: string): void => this.#draft.set({ option: this.option, notes });

  submit = (): Promise<void> => this.#draft.clear();
}

export function useFixtureAnswer(key: () => string): FixtureAnswer {
  return new FixtureAnswerState(key);
}
