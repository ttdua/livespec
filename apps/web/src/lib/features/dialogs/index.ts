export type { DialogKind, MainPanelProps } from "./dialog-kind.ts";
export { getDialogStack } from "./hooks/use-dialog-stack.svelte.ts";
export { useDialogDraft } from "./hooks/use-dialog-draft.svelte.ts";
export { registerDialogKinds } from "./kinds.ts";
export { dialogMutations } from "./hooks/dialog-mutations.ts";
export { activeWatches } from "./hooks/use-stack-versions.svelte.ts";
export {
  dialogActions,
  registerDialogActions,
  visibleActions,
  type DialogAction,
} from "./actions.ts";
// Client-safe re-export for features that reconnect the stack's stream (the dev fixture's edit flow).
export { watchItems } from "./remote/item.remote.ts";
// Client-safe re-export for the chat composer, which prefills from the title of the dialog below.
export { getItem } from "./remote/item.remote.ts";
export { getDraft } from "./remote/draft.remote.ts";
export { dialogKind } from "./kinds.ts";
export {
  useLiveRefresh,
  type LiveItem,
  type LiveRefresh,
  type Settling,
} from "./hooks/use-live-refresh.svelte.ts";
export { useFirstLoad, type FirstLoadHook } from "./hooks/use-first-load.svelte.ts";
export { useVersionAtOpen } from "./hooks/use-version-at-open.svelte.ts";
