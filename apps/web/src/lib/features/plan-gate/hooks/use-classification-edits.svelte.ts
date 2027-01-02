import type { ClassificationEdit } from "@livespec/units/edits";
import type { RequestViewProps } from "#lib/features/requests/index.ts";
import { editOf, withEdit } from "../domain/classification-edits.ts";
import type { PlanUnitView } from "../domain/types.ts";

type Change = Partial<Omit<ClassificationEdit, "unit">>;

export interface ClassificationEdits {
  /** The values of `unit` with the user's edit of it. */
  of(unit: PlanUnitView): ClassificationEdit;
  /** Keeps `change` of `unit` in the draft, unless an answer is on its way. */
  change(unit: PlanUnitView, change: Change): void;
}

type ClassificationEditsInput = Readonly<{
  units: () => readonly PlanUnitView[];
  draft: () => RequestViewProps["draft"];
  /** An answer is on its way. */
  locked: () => boolean;
}>;

class ClassificationEditsState implements ClassificationEdits {
  readonly #input: ClassificationEditsInput;

  constructor(input: ClassificationEditsInput) {
    this.#input = input;
  }

  of = (unit: PlanUnitView): ClassificationEdit => editOf(this.#input.draft().value.edits, unit);

  change = (unit: PlanUnitView, change: Change): void => {
    if (this.#input.locked()) return;
    const draft = this.#input.draft();
    draft.setEdits(withEdit(this.#input.units(), draft.value.edits, unit, change));
  };
}

/** The edits of the classification of the units, kept in the answer draft. */
export function useClassificationEdits(input: ClassificationEditsInput): ClassificationEdits {
  return new ClassificationEditsState(input);
}
