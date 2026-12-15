// Client-safe exports only; server code is imported by path (composition root).
export * from "./domain.ts";
export { default as NotificationsToggle } from "./components/NotificationsToggle.svelte";
export { useBrowserNotifications } from "./hooks/use-browser-notifications.svelte.ts";
export {
  getNotificationPermission,
  setNotificationPermission,
  useNotificationPermission,
} from "./hooks/use-notification-permission.svelte.ts";
export type { NotificationPermissionState } from "./hooks/use-notification-permission.svelte.ts";
export { useTitleBadge } from "./hooks/use-title-badge.svelte.ts";
