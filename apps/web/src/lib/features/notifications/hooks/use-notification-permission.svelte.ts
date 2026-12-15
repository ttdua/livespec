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
    // A change in the browser settings updates the state; failures are ignored.
    const watch = async () => {
      try {
        status = await navigator.permissions.query({ name: "notifications" });
        if (disposed) return;
        status.addEventListener("change", sync);
      } catch {
        // Permissions API unavailable: the state still updates through request().
      }
    };
    void watch();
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
