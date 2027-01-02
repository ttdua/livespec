import { BUILD_MODES, CAPABILITY_TAGS, DIFFICULTIES, isOneOf } from "@livespec/contracts";
import type { ClassificationEdit } from "@livespec/units/edits";
import { editOf, withEdit } from "../domain/classification-edits.ts";
import type { PlanUnitView } from "../domain/types.ts";

type Change = Partial<Omit<ClassificationEdit, "unit">>;

export interface ClassificationEdits {
  /** The values of `unit` with the user's edit of it. */
  of(unit: PlanUnitView): ClassificationEdit;
  /**
   * These keep the value of a control in the draft. An unknown value is ignored, as is any value
   * while an answer is on its way.
   */
  setDifficulty(unit: PlanUnitView, value: string): void;
  setBuildMode(unit: PlanUnitView, value: string): void;
  setTag(unit: PlanUnitView, value: string, checked: boolean): void;
}

type ClassificationEditsInput = Readonly<{
  units: () => readonly PlanUnitView[];
  /** The part of the answer draft that holds the edits. */
  draft: () => Readonly<{
    value: Readonly<{ edits?: unknown }>;
    setEdits: (edits: unknown) => void;
  }>;
  /** An answer is on its way. */
  locked: () => boolean;
}>;

class ClassificationEditsState implements ClassificationEdits {
  readonly #input: ClassificationEditsInput;

  constructor(input: ClassificationEditsInput) {
    this.#input = input;
  }

  of = (unit: PlanUnitView): ClassificationEdit => editOf(this.#input.draft().value.edits, unit);

  setDifficulty = (unit: PlanUnitView, value: string): void => {
    if (isOneOf(DIFFICULTIES, value)) this.#change(unit, { difficulty: value });
  };

  setBuildMode = (unit: PlanUnitView, value: string): void => {
    if (isOneOf(BUILD_MODES, value)) this.#change(unit, { buildMode: value });
  };

  setTag = (unit: PlanUnitView, value: string, checked: boolean): void => {
    if (!isOneOf(CAPABILITY_TAGS, value)) return;
    const others = this.of(unit).tags.filter((tag) => tag !== value);
    this.#change(unit, { tags: checked ? [...others, value] : others });
  };

  #change = (unit: PlanUnitView, change: Change): void => {
    if (this.#input.locked()) return;
    const draft = this.#input.draft();
    draft.setEdits(withEdit(this.#input.units(), draft.value.edits, unit, change));
  };
}

/** The edits of the classification of the units, kept in the answer draft. */
export function useClassificationEdits(input: ClassificationEditsInput): ClassificationEdits {
  return new ClassificationEditsState(input);
}
