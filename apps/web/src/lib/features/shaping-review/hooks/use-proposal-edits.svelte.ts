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

/** The edits of the proposed changes, kept in the answer draft. */
export function useProposalEdits({ brief, draft, locked }: ProposalEditsInput): ProposalEdits {
  const value = $derived.by(() => {
    const shown = brief();
    return shown === undefined ? [] : fittingEdits(shown, draft().value.edits);
  });
  const edit = (next: readonly ProposalEdit[]): void => {
    if (!locked()) draft().setEdits(next);
  };
  return {
    get value() {
      return value;
    },
    rename: (index, base) => edit(withName(value, index, base)),
    prioritize: (index, priority) => edit(withPriority(value, index, priority)),
    depend: (index, dependency, on) => edit(withDependency(value, index, dependency, on)),
  };
}
