import { getDialogStack } from "#lib/features/dialogs/index.ts";
import { leaveNewlyWaiting, newlyWaiting } from "../remote/notifications.remote.ts";
import { getNotificationPermission } from "./use-notification-permission.svelte.ts";

/** Shows a browser notification for each newly waiting request of the project; needs granted permission. */
export function useBrowserNotifications(projectId: () => string): void {
  const permission = getNotificationPermission();
  const stack = getDialogStack();
  const shown = new Set<string>();
  // One lease per mount and project: the server stream outlives the reader by ~30 s after in-app
  // navigation, so leaving hands the lease back explicitly.
  const args = $derived.by(() =>
    permission.state === "granted"
      ? { projectId: projectId(), leaseId: crypto.randomUUID() }
      : undefined,
  );
  // The feed exists only while permission is granted; creating it registers the open tab.
  const feed = $derived(args === undefined ? undefined : newlyWaiting(args));

  $effect(() => {
    const leaving = args;
    if (leaving === undefined) return;
    return () => {
      void leaveNewlyWaiting(leaving).catch(() => {});
    };
  });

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
