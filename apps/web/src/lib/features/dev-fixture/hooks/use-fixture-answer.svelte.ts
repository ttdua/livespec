import * as v from "valibot";
import { useDialogDraft } from "#lib/features/dialogs/index.ts";

export const FIXTURE_OPTIONS = ["A", "B"] as const;
export const fixtureOptionSchema = v.picklist(FIXTURE_OPTIONS);

/** The `body` of a fixture item; the dialog stack hands it over untyped. */
export const fixtureBodySchema = v.object({ paragraphs: v.number() });

const fixtureDraftSchema = v.object({
  option: v.nullable(fixtureOptionSchema),
  notes: v.string(),
});

export type FixtureDraft = v.InferOutput<typeof fixtureDraftSchema>;
export type FixtureOption = v.InferOutput<typeof fixtureOptionSchema>;

export interface FixtureAnswer {
  readonly option: FixtureOption | null;
  readonly notes: string;
  setOption(option: FixtureOption | null): void;
  setNotes(notes: string): void;
  /** Clears the stored draft and the form. */
  submit(): Promise<void>;
}

const EMPTY: FixtureDraft = { option: null, notes: "" };

class FixtureAnswerState implements FixtureAnswer {
  readonly #draft;

  constructor(key: () => string) {
    this.#draft = useDialogDraft(key, fixtureDraftSchema);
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
