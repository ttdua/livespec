import type { WebScreen } from "@e2e-dev/web";

/** An end of the loaded messages, or the text of a loaded message to put at the top of the view. */
export type ScrollTarget = "top" | "bottom" | { message: string };

/** Scrolls the conversation of the topmost chat to `target`. */
export const scrollChatTo = (screen: WebScreen, target: ScrollTarget) =>
  screen.evaluate((to: ScrollTarget) => {
    const list = [...document.querySelectorAll("[data-chat-list]")].at(-1);
    if (list === undefined) throw new Error("no chat list");
    if (to === "top") list.scrollTop = 0;
    else if (to === "bottom") list.scrollTop = list.scrollHeight;
    else {
      const row = [...list.querySelectorAll("[data-message-id]")].find(
        (el) => el.querySelector("p")?.textContent === to.message,
      );
      if (row === undefined) throw new Error(`no loaded message ${to.message}`);
      list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top;
    }
    return null;
  }, target);

/** The top of the loaded message `text` relative to the top of the topmost chat's list, in pixels. */
export const messageTop = (screen: WebScreen, text: string): Promise<number> =>
  screen.evaluate((wanted: string) => {
    const list = [...document.querySelectorAll("[data-chat-list]")].at(-1);
    if (list === undefined) throw new Error("no chat list");
    const row = [...list.querySelectorAll("[data-message-id]")].find(
      (el) => el.querySelector("p")?.textContent === wanted,
    );
    if (row === undefined) throw new Error(`no loaded message ${wanted}`);
    return row.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }, text);
