import { getDialogStack } from "#lib/features/dialogs/index.ts";
import { getShortcuts } from "#lib/shared/hooks/use-shortcuts.svelte.ts";

/** Binds `Ctrl+J` / `Meta+J` in the global scope to open the chat of the page's project; a no-op without one. */
export function useChatShortcut(projectId: () => string | undefined): void {
  const shortcuts = getShortcuts();
  const dialogs = getDialogStack();
  // The effect returns the unbind, so a remount does not bind twice.
  $effect(() =>
    shortcuts.bind("global", "mod+j", () => {
      const id = projectId();
      if (id !== undefined && id !== "") dialogs.openOrReturn({ kind: "chat", id });
    }),
  );
}
