import { parseSpecDialogId } from "#lib/features/specs/domain/spec-dialog-id.ts";

/** The project of a spec item dialog, from its `<projectId>~<docId>` dialog id. */
export function specProjectId(dialogId: string): string {
  return parseSpecDialogId(dialogId)?.projectId ?? "";
}
