import type { WebContext } from "@e2e-dev/web";

export type Permission = "granted" | "denied" | "default" | "unsupported";

/**
 * Replaces `Notification` (and the permissions query) with a recorder in every document the context
 * loads from now on, so call it before the app opens.
 */
export async function stubNotification(context: WebContext, permission: Permission): Promise<void> {
  await context.addInitScript((initial: Permission) => {
    if (initial === "unsupported") {
      Reflect.deleteProperty(window, "Notification");
      return;
    }
    const notes: unknown[] = [];
    Reflect.set(window, "__notes", notes);
    const state = { permission: initial };
    class FakeNotification {
      static get permission() {
        return state.permission;
      }
      static requestPermission() {
        state.permission = "granted";
        return Promise.resolve("granted");
      }
      title: string;
      body: string;
      tag: string;
      onclick: (() => void) | null = null;
      constructor(title: string, options?: { body?: string; tag?: string }) {
        this.title = title;
        this.body = options?.body ?? "";
        this.tag = options?.tag ?? "";
        notes.push(this);
      }
    }
    Object.defineProperty(window, "Notification", { value: FakeNotification, configurable: true });
    Object.defineProperty(navigator, "permissions", {
      value: { query: () => Promise.reject(new Error("stubbed")) },
      configurable: true,
    });
  }, permission);
}
