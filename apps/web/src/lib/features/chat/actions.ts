import { registerDialogActions, type DialogAction } from "#lib/features/dialogs/index.ts";

/** Opens the chat of `projectId`, or returns to it when it is already in the stack. */
export const chatAction: DialogAction = {
  id: "chat",
  label: "Chat",
  needsProject: true,
  run: ({ projectId, stack }) => stack.openOrReturn({ kind: "chat", id: projectId }),
};

registerDialogActions([chatAction]);
