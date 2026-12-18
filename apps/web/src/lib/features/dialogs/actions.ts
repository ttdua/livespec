import type { DialogStackHook } from "./stack-hook.ts";

/** A button in every dialog header, registered once at startup. */
export type DialogAction = {
  id: string;
  label: string;
  needsProject: boolean;
  run(ctx: { projectId: string; stack: DialogStackHook }): void;
};

// Static registration code, not user data: filled once at startup.
const actions = new Map<string, DialogAction>();

export function registerDialogActions(list: readonly DialogAction[]): void {
  // A re-evaluated registration point (HMR) brings new objects under the same ids: they replace.
  for (const action of list) actions.set(action.id, action);
}

export function dialogActions(): readonly DialogAction[] {
  return [...actions.values()];
}

/** The actions to show: those needing a project only when one is known. */
export function visibleActions(
  list: readonly DialogAction[],
  projectId: string | undefined,
): readonly DialogAction[] {
  return list.filter((action) => !action.needsProject || projectId !== undefined);
}
