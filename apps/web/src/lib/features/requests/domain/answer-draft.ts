import { parseChoice, type Choice } from "./choice.ts";
import type { AnswerDraft, AnswerMode } from "./types.ts";

function isOffered(choice: Choice, mode: AnswerMode): boolean {
  if (mode.kind !== "form") return false;
  if (choice.kind === "own") return mode.ownAnswer;
  if (choice.kind === "changes") return mode.requestChanges;
  return mode.options.some((o) => o.id === choice.id);
}

/** The draft without a choice the content no longer offers; the texts and comments stay. */
export function offeredDraft(draft: AnswerDraft, mode: AnswerMode): AnswerDraft {
  const choice = draft.choice === null ? undefined : parseChoice(draft.choice);
  const offered = choice !== undefined && isOffered(choice, mode);
  return offered ? draft : { ...draft, choice: null };
}
