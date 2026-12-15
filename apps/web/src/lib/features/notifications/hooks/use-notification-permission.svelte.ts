import { onMount } from "svelte";

export interface NotificationPermissionState {
  readonly state: NotificationPermission | "unsupported";
  request(): Promise<void>;
}

export function useNotificationPermission(): NotificationPermissionState {
  let state = $state<NotificationPermission | "unsupported">("unsupported");

  onMount(() => {
    if (typeof Notification !== "undefined") state = Notification.permission;
  });

  return {
    get state() {
      return state;
    },
    async request() {
      if (typeof Notification === "undefined") return;
      state = await Notification.requestPermission();
    },
  };
}
