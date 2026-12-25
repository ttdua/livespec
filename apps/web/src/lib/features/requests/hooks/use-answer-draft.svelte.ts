import { useDialogDraft } from "#lib/features/dialogs/index.ts";
import { answerDraftKey, shownDraft, type AnswerDraft, type AnswerMode } from "../domain.ts";
import { answerDraftSchema } from "../schemas/answer.schema.ts";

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
  /** Drops the draft and a save that is still pending; rejects when the stored one stays. */
  clear(): Promise<void>;
}

/** The answer draft of request `id`; edit it only once the stored draft was read. */
export function useAnswerDraft(
  id: () => string,
  mode: () => AnswerMode | undefined,
): AnswerDraftHook {
  const draft = useDialogDraft(() => answerDraftKey(id()), answerDraftSchema);
  const shown = (): AnswerDraft => shownDraft(draft.value, mode());
  const edit = (change: Partial<AnswerDraft>): void => draft.set({ ...shown(), ...change });
  return {
    get value() {
      return shown();
    },
    get saveFailed() {
      return draft.saveFailed;
    },
    choose: (choice) => edit({ choice }),
    setOwnAnswer: (ownAnswer) => edit({ ownAnswer }),
    setNotes: (notes) => edit({ notes }),
    setComments: (comments) => edit({ comments }),
    clear: () => draft.clear(),
  };
}
