import { createContext, onMount } from "svelte";

export interface NotificationPermissionState {
  readonly state: NotificationPermission | "unsupported";
  request(): Promise<void>;
}

/** One permission state per page: the project layout sets it, the toggle and the feed hook read it. */
export const [getNotificationPermission, setNotificationPermission] =
  createContext<NotificationPermissionState>();

export function useNotificationPermission(): NotificationPermissionState {
  let state = $state<NotificationPermission | "unsupported">("unsupported");

  onMount(() => {
    if (typeof Notification === "undefined") return undefined;
    state = Notification.permission;
    const sync = () => {
      state = Notification.permission;
    };
    let status: PermissionStatus | undefined;
    let disposed = false;
    const watch = async () => {
      status = await navigator.permissions.query({ name: "notifications" });
      if (disposed) return;
      status.addEventListener("change", sync);
    };
    void watch().catch(() => undefined);
    return () => {
      disposed = true;
      status?.removeEventListener("change", sync);
    };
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
