import type { WebContext, WebScreen } from "@e2e-dev/web";

const LOG = "__inputLog";

/**
 * Notes, in every document the context loads from now on, each pointer click and each Enter press,
 * with its modifiers as in `Control+Enter`, and what it reached: the text of a button or link, the
 * label of a text field, else `no control`. A recording can reach its goal in more than one way; the
 * log proves the way the check is about.
 */
export async function logInput(context: WebContext): Promise<void> {
  await context.addInitScript((key: string) => {
    const log: string[] = [];
    Reflect.set(window, key, log);
    const note = (action: string, target: EventTarget | null): void => {
      const control =
        target instanceof Element ? target.closest("button, a, input, textarea") : null;
      const isField = control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement;
      const text = isField
        ? (control.getAttribute("aria-label") ?? control.labels?.[0]?.textContent)
        : control?.textContent;
      log.push(`${action} on ${text?.replace(/\s+/g, " ").trim() ?? "no control"}`);
    };
    addEventListener(
      "keydown",
      (event) => {
        if (Reflect.get(event, "key") !== "Enter") return;
        const modifiers = [
          ["ctrlKey", "Control+"],
          ["metaKey", "Meta+"],
          ["altKey", "Alt+"],
          ["shiftKey", "Shift+"],
        ] as const;
        const held = modifiers.filter(([flag]) => Reflect.get(event, flag) === true);
        note(`${held.map(([, prefix]) => prefix).join("")}Enter`, event.target);
      },
      true,
    );
    addEventListener(
      "click",
      (event) => {
        // the click a key press causes has no click count
        if (Number(Reflect.get(event, "detail")) > 0) note("click", event.target);
      },
      true,
    );
  }, LOG);
}

/** What `logInput` noted in the current document, oldest first. */
export const inputLog = (screen: WebScreen): Promise<string[]> =>
  screen.evaluate((key: string) => Reflect.get(window, key) as string[], LOG);
