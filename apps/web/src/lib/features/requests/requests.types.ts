import type { AnswerDraft } from "./domain/types.ts";

/** The answer being written, saved as the draft of its request while the user edits. */
export interface AnswerDraftHook {
  /** Empty without a stored draft; a choice the content does not offer reads as none. */
  readonly value: AnswerDraft;
  /** The last edit could not be saved; it stays in `value`. */
  readonly saveFailed: boolean;
  /** `choice` is an encoded `Choice`, see `formatChoice`. */
  choose(choice: string): void;
  setOwnAnswer(text: string): void;
  setNotes(text: string): void;
  setComments(comments: AnswerDraft["comments"]): void;
  setEdits(edits: unknown): void;
  /** Drops the draft and a save that is still pending; rejects when the stored one stays. */
  clear(): Promise<void>;
}
