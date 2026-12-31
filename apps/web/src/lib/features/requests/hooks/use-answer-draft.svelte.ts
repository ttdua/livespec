import { useDialogDraft } from "#lib/features/dialogs/index.ts";
import {
  answerDraftKey,
  shownDraft,
  withEdits,
  type AnswerDraft,
  type AnswerMode,
} from "../domain.ts";
import type { AnswerDraftHook } from "../requests.types.ts";
import { answerDraftSchema } from "../schemas/answer.schema.ts";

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
    setEdits: (edits) => draft.set(withEdits(shown(), edits)),
    clear: () => draft.clear(),
  };
}
