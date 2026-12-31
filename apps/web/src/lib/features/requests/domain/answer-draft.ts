import { parseChoice, type Choice } from "./choice.ts";
import type { AnswerDraft, AnswerMode } from "./types.ts";

function isOffered(choice: Choice, mode: AnswerMode): boolean {
  if (mode.kind !== "form") return false;
  if (choice.kind === "own") return mode.ownAnswer;
  if (choice.kind === "changes") return mode.requestChanges;
  return mode.options.some((o) => o.id === choice.id);
}

const EMPTY_DRAFT: AnswerDraft = { choice: null, ownAnswer: "", notes: "", comments: [] };

/** The key of the stored draft of request `id`. */
export const answerDraftKey = (id: string): string => `request:${id}`;

/** `draft` with `edits`; `undefined` drops the key, because a draft is stored as JSON. */
export function withEdits(draft: AnswerDraft, edits: unknown): AnswerDraft {
  const { edits: _, ...rest } = draft;
  return edits === undefined ? rest : { ...rest, edits };
}

/** The draft without a choice the content no longer offers; the texts and comments stay. */
export function offeredDraft(draft: AnswerDraft, mode: AnswerMode): AnswerDraft {
  const choice = draft.choice === null ? undefined : parseChoice(draft.choice);
  const offered = choice !== undefined && isOffered(choice, mode);
  return offered ? draft : { ...draft, choice: null };
}

/** The draft the form shows; `mode` is `undefined` while the content is not known. */
export function shownDraft(
  stored: AnswerDraft | undefined,
  mode: AnswerMode | undefined,
): AnswerDraft {
  const draft = stored ?? EMPTY_DRAFT;
  return mode === undefined ? draft : offeredDraft(draft, mode);
}
