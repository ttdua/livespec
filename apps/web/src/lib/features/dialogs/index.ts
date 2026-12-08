export type { DialogKind, MainPanelProps } from "./dialog-kind.ts";
export { getDialogStack } from "./hooks/use-dialog-stack.svelte.ts";
export { useDialogDraft } from "./hooks/use-dialog-draft.svelte.ts";
export { registerDialogKinds } from "./kinds.ts";
// Client-safe re-export for features that watch an item (e.g. the dev fixture's edit flow).
export { watchItem } from "./remote/item.remote.ts";
