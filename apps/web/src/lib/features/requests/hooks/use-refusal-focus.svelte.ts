import { refusalTarget } from "../domain.ts";
import type { AnswerForm } from "./use-answer-form.svelte.ts";

export interface RefusalFocus {
  /** On the form's `submit`: a refusal by the preflight calls nothing else. */
  submitted(): void;
  /** Moves the focus to what the shown refusal is about. */
  refused(): void;
}

type RefusalFocusInput = Readonly<{
  form: () => HTMLFormElement | null;
  answer: () => AnswerForm;
}>;

function elementOf(form: HTMLFormElement, target: string): HTMLElement | null {
  if (target !== "choice") return form.querySelector(`[data-field="${target}"]`);
  return form.querySelector('[role="radio"][tabindex="0"]') ?? form.querySelector('[role="radio"]');
}

/**
 * Keeps the focus on what a refused answer is about. The preflight ends within microtasks, so an
 * answer it let through is sending by the next task.
 */
export function useRefusalFocus({ form, answer }: RefusalFocusInput): RefusalFocus {
  function refused(): void {
    const shown = answer();
    const target = refusalTarget({
      choice: shown.issues("choice"),
      ownAnswer: shown.issues("ownAnswer"),
      notes: shown.issues("notes"),
      contentVersion: shown.issues("contentVersion"),
      error: shown.error,
    });
    const element = form();
    if (target !== undefined && element !== null) elementOf(element, target)?.focus();
  }

  return {
    refused,
    submitted: () => {
      setTimeout(() => {
        if (!answer().sending) refused();
      });
    },
  };
}
