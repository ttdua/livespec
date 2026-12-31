import type { Brief } from "@livespec/shapings";
import type { ProposalEdit } from "@livespec/shapings/proposal";
import type { AnswerDraftHook } from "#lib/features/requests/index.ts";
import {
  fittingEdits,
  withDependency,
  withName,
  withPriority,
  type Dependency,
} from "../domain/proposal-edits.ts";

export interface ProposalEdits {
  /** The edits of the draft, or the brief's own values; empty without a brief. */
  readonly value: readonly ProposalEdit[];
  rename(index: number, base: string): void;
  prioritize(index: number, priority: string): void;
  depend(index: number, dependency: Dependency, on: boolean): void;
}

type ProposalEditsInput = Readonly<{
  /** The brief that can be edited; `undefined` while there is none. */
  brief: () => Brief | undefined;
  draft: () => AnswerDraftHook;
  /** An answer is on its way. */
  locked: () => boolean;
}>;

class ProposalEditsState implements ProposalEdits {
  readonly #input: ProposalEditsInput;
  readonly #value: readonly ProposalEdit[];

  constructor(input: ProposalEditsInput) {
    this.#input = input;
    this.#value = $derived.by(() => {
      const shown = input.brief();
      return shown === undefined ? [] : fittingEdits(shown, input.draft().value.edits);
    });
  }

  get value(): readonly ProposalEdit[] {
    return this.#value;
  }

  rename = (index: number, base: string): void => {
    this.#store(withName(this.#value, index, base));
  };

  prioritize = (index: number, priority: string): void => {
    this.#store(withPriority(this.#value, index, priority));
  };

  depend = (index: number, dependency: Dependency, on: boolean): void => {
    this.#store(withDependency(this.#value, index, dependency, on));
  };

  #store(next: readonly ProposalEdit[]): void {
    if (!this.#input.locked()) this.#input.draft().setEdits(next);
  }
}

/** The edits of the proposed changes, kept in the answer draft. */
export function useProposalEdits(input: ProposalEditsInput): ProposalEdits {
  return new ProposalEditsState(input);
}
