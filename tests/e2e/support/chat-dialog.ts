import type { WebContext, WebScreen } from "@e2e-dev/web";
import { expect, type Locator } from "e2e";
import { whenHydrated } from "../../../e2e/pending.ts";

/** The topmost dialog, which is the chat once `openChat` returned. */
export const chatDialog = (screen: WebScreen): Locator => screen.getByRole("dialog").last();

/** The messages of the chat, oldest first. */
export const chatMessages = (screen: WebScreen): Locator =>
  screen.locator("[data-message-id]", { within: chatDialog(screen) });

/** Opens the chat of the project by its deep link and waits until the app has hydrated. */
export async function openChat(screen: WebScreen, projectId: string): Promise<Locator> {
  await screen.navigate(`/?d=chat:${projectId}`, { waitUntil: "load" });
  await whenHydrated(screen);
  const dialog = chatDialog(screen);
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

/** Response headers that describe the encoded upstream body, not the decoded one handed on. */
const ENCODING_HEADERS = new Set(["content-encoding", "content-length"]);

/**
 * Holds the response of the next request of the remote `name`: the server handles the request at
 * once, the client gets the answer after `release()`. `reached` resolves when the request was
 * handled and is held.
 */
export async function holdRoute(
  context: WebContext,
  name: string,
): Promise<{ reached: Promise<void>; release(): void }> {
  const released = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  await context.route(
    new RegExp(`/_app/remote/[^/]+/${name}(?![A-Za-z])`),
    async (route) => {
      const response = await route.fetch();
      reached.resolve();
      await released.promise;
      const headers = Object.entries(response.headers).filter(([k]) => !ENCODING_HEADERS.has(k));
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(headers),
        body: await response.body(),
      });
    },
    { times: 1 },
  );
  return { reached: reached.promise, release: () => released.resolve() };
}
