import { getDialogStack } from "#lib/features/dialogs/index.ts";
import { newlyWaiting } from "../remote/notifications.remote.ts";
import { useNotificationPermission } from "./use-notification-permission.svelte.ts";

/** Shows a browser notification for each newly waiting request of the project; needs granted permission. */
export function useBrowserNotifications(projectId: () => string): void {
  const permission = useNotificationPermission();
  const stack = getDialogStack();
  const shown = new Set<string>();
  // The feed exists only while permission is granted; creating it registers the open tab.
  const feed = $derived(permission.state === "granted" ? newlyWaiting(projectId()) : undefined);

  $effect(() => {
    for (const row of feed?.current ?? []) {
      const tag = `request:${row.id}:${row.round}`;
      if (shown.has(tag)) continue;
      shown.add(tag);
      const notification = new Notification(row.ask, { body: row.whyNow, tag });
      notification.onclick = () => {
        window.focus();
        stack.open({ kind: "request", id: row.id });
      };
    }
  });
}
