import { expect, type Locator, type Page } from "@playwright/test";
import { whenHydrated } from "./fixture.ts";

/** The topmost dialog, which is the chat once `openChat` returned. */
export const chatDialog = (page: Page): Locator => page.getByRole("dialog").last();

/** The messages of the chat, oldest first. */
export const chatMessages = (page: Page): Locator => chatDialog(page).locator("[data-message-id]");

/** Opens the chat of the project by its deep link and waits until the app has hydrated. */
export async function openChat(page: Page, projectId: string): Promise<Locator> {
  await page.goto(`/?d=chat:${projectId}`);
  await whenHydrated(page);
  const dialog = chatDialog(page);
  await expect(dialog.getByRole("textbox", { name: "Message" })).toBeVisible();
  return dialog;
}

/** `@[label](ref:kind/id@1)`: the stored markup of a chip. */
export const chipMarkup = (label: string, kind: string, id: string | number): string =>
  `@[${label}](ref:${kind}/${id}@1)`;

/** Resolves with the last value once `read` returned it over three samples in a row. */
export async function settled(read: () => Promise<number>, samples = 3): Promise<number> {
  let last = -1;
  let stable = 0;
  await expect
    .poll(
      async () => {
        const now = await read();
        stable = now === last ? stable + 1 : 0;
        last = now;
        return stable;
      },
      { intervals: [500], timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(samples);
  return last;
}

/** The remote requests the page makes from now on, by function name. */
export function remoteRequests(page: Page): { names(): string[] } {
  const names: string[] = [];
  page.on("request", (r) => {
    const name = remoteName(r.url());
    if (name !== undefined) names.push(name);
  });
  return { names: () => [...names] };
}

/** The remote function a request goes to, from `/_app/remote/<hash>/<name>`. */
export const remoteName = (url: string): string | undefined =>
  /\/_app\/remote\/[^/]+\/([A-Za-z]+)/.exec(url)?.[1];

/** Types `text` into the composer and sends it with the button. */
export async function sendText(page: Page, text: string): Promise<void> {
  const editor = chatDialog(page).getByRole("textbox", { name: "Message" });
  await editor.fill(text);
  await chatDialog(page).getByRole("button", { name: "Send" }).click();
}

/**
 * Holds the response of the remote `name`: the server handles the request at once, the client gets
 * the answer after `release()`. `reached` resolves when the request was handled and is held.
 */
export function holdRoute(page: Page, name: string): { reached: Promise<void>; release(): void } {
  let release = (): void => undefined;
  const released = new Promise<void>((done) => (release = done));
  let reach = (): void => undefined;
  const reached = new Promise<void>((done) => (reach = done));
  void page.route(
    (url) => remoteName(url.href) === name,
    async (route) => {
      const response = await route.fetch();
      reach();
      await released;
      await route.fulfill({ response });
      await page.unroute((url) => remoteName(url.href) === name);
    },
  );
  return { reached, release: () => release() };
}
