import { correctedIssues } from "../domain.ts";

export interface PreflightIssues {
  /** On each submit, with the preflight's failures of what is submitted. */
  submitted(failures: readonly string[]): void;
  /** After each edit, with the preflight's failures of what the form holds now. */
  edited(failures: readonly string[]): void;
  /** `messages` without the failures corrected since the last submit. */
  shown(messages: readonly string[]): readonly string[];
}

class PreflightIssuesState implements PreflightIssues {
  #submitted: readonly string[] = [];
  #corrected = $state.raw<ReadonlySet<string>>(new Set());

  submitted = (failures: readonly string[]): void => {
    this.#submitted = failures;
    this.#corrected = new Set();
  };

  edited = (failures: readonly string[]): void => {
    const next = correctedIssues(this.#corrected, this.#submitted, failures);
    if (next.size !== this.#corrected.size) this.#corrected = next;
  };

  shown = (messages: readonly string[]): readonly string[] =>
    messages.filter((message) => !this.#corrected.has(message));
}

/** Which issues of a form still show: a preflight issue goes once its field is corrected. */
export function usePreflightIssues(): PreflightIssues {
  return new PreflightIssuesState();
}
