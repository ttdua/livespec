import type { DialogStackHook } from "./hooks/use-dialog-stack.svelte.ts";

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
  for (const action of list) {
    const existing = actions.get(action.id);
    // The same object again is HMR re-evaluating the registration point.
    if (existing === action) continue;
    if (existing !== undefined) throw new Error(`dialog action already registered: ${action.id}`);
    actions.set(action.id, action);
  }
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
