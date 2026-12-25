import { originToConfirm } from "../domain/provider-origin.ts";

export type OriginGuardState = {
  /** The new origin the user has not decided about. */
  readonly question: string | null;
  /** The origin the user kept the key for. */
  readonly kept: string | null;
  /** The origin the latest clear was asked for. */
  readonly clearing: string | null;
  readonly cleared: boolean;
};

export const UNASKED: OriginGuardState = {
  question: null,
  kept: null,
  clearing: null,
  cleared: false,
};

type Deps = {
  /** The stored custom provider as the list has it now, if any. */
  readonly stored: () => { readonly baseUrl: string; readonly hasKey: boolean } | undefined;
  readonly submit: () => void;
  /** Holds the state; a reactive holder makes the guard reactive. */
  readonly state: { current: OriginGuardState };
};

/** Holds a save back until the user chose what happens to a key that would reach a new origin. */
export interface OriginGuard {
  readonly question: string | null;
  /** Whether the key was cleared here and is still not set. */
  readonly keyCleared: boolean;
  /** Whether a save of the base URL `typed` may be sent; otherwise the question is asked. */
  mayLeave(typed: string): boolean;
  /** Answers the question: submits with the key. */
  keep(): void;
  /** Notes the origin a clear is asked for; `false` when there is no question to answer. */
  clearStarts(): boolean;
  /** Submits after the clear, unless its question was withdrawn meanwhile. */
  clearAccepted(): void;
  /** Drops the question and an earlier answer. */
  withdraw(): void;
}

export function createOriginGuard({ stored, submit, state }: Deps): OriginGuard {
  const update = (change: Partial<OriginGuardState>): void => {
    state.current = { ...state.current, ...change };
  };
  return {
    get question() {
      return state.current.question;
    },
    get keyCleared() {
      return state.current.cleared && stored()?.hasKey !== true;
    },
    mayLeave(typed) {
      const question = originToConfirm(stored(), typed, state.current.kept);
      update({ question });
      return question === null;
    },
    keep() {
      update({ kept: state.current.question, question: null });
      submit();
    },
    clearStarts() {
      const { question } = state.current;
      update({ clearing: question });
      return question !== null;
    },
    clearAccepted() {
      const { question, clearing } = state.current;
      const answered = question !== null && question === clearing;
      update({ cleared: true, question: answered ? null : question });
      if (answered) submit();
    },
    withdraw() {
      update({ question: null, kept: null });
    },
  };
}
