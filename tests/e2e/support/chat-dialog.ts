import type { RequestTracker, WebContext, WebScreen } from "@e2e-dev/web";
import { expect, type Locator } from "e2e";
import { whenHydrated, whenLoaded } from "../../../e2e/pending.ts";
import { openLoaded } from "./loaded-screen.ts";
import { trackRemote, untilQuiet } from "./tracking.ts";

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

/** `openChat`, then waits for the page to settle, so an agent step records only its own effect. */
export async function openLoadedChat(screen: WebScreen, projectId: string): Promise<Locator> {
  const dialog = await openChat(screen, projectId);
  await whenLoaded(screen);
  return dialog;
}

/**
 * Opens the chat, waits until the page sends nothing more, then returns a tracker of the remote
 * requests from now on. `context` must hold only `screen`.
 */
export async function openQuietChat(
  context: WebContext,
  screen: WebScreen,
  projectId: string,
): Promise<RequestTracker> {
  await openLoaded(context, screen, `/?d=chat:${projectId}`, ["watchChat"]);
  await expect(chatDialog(screen).getByRole("textbox", "Message")).toBeVisible();
  await whenLoaded(screen);
  const settling = await context.trackRequests(undefined, { captureBodies: false });
  await settled(() => settling.count);
  await settling.stop();
  return trackRemote(context);
}

/** `@[label](ref:kind/id@1)`: the stored markup of a chip. */
export const chipMarkup = (label: string, kind: string, id: string | number): string =>
  `@[${label}](ref:${kind}/${id}@1)`;

/** `untilQuiet` with the shorter interval of the chat checks. */
export const settled = (read: () => number | Promise<number>, samples = 3): Promise<number> =>
  untilQuiet(read, { samples, intervalMs: 500 });

/** Response headers that describe the encoded upstream body, not the decoded one handed on. */
const ENCODING_HEADERS = new Set(["content-encoding", "content-length"]);

const remoteUrl = (name: string): RegExp => new RegExp(`/_app/remote/[^/]+/${name}(?![A-Za-z])`);

export interface Held {
  /** Resolves when the request is held. */
  reached: Promise<void>;
  release(): void;
}

/** Holds the next request of the remote `name`: the server gets it only after `release()`. */
export async function holdRequest(context: WebContext, name: string): Promise<Held> {
  const released = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  await context.route(
    remoteUrl(name),
    async (route) => {
      reached.resolve();
      await released.promise;
      await route.continue();
    },
    { times: 1 },
  );
  return { reached: reached.promise, release: () => released.resolve() };
}

/**
 * Holds the response of the next request of the remote `name`: the server handles the request at
 * once, the client gets the answer after `release()`. `reached` resolves when the request was
 * handled and is held, `delivered` when the answer was handed to the client. `beforeHandled` runs
 * while the request has not reached the server yet.
 */
export async function holdRoute(
  context: WebContext,
  name: string,
  beforeHandled?: () => Promise<unknown>,
): Promise<Held & { delivered: Promise<void> }> {
  const released = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<void>();
  await context.route(
    remoteUrl(name),
    async (route) => {
      await beforeHandled?.();
      const response = await route.fetch();
      reached.resolve();
      await released.promise;
      const headers = Object.entries(response.headers).filter(([k]) => !ENCODING_HEADERS.has(k));
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(headers),
        body: await response.body(),
      });
      delivered.resolve();
    },
    { times: 1 },
  );
  return {
    reached: reached.promise,
    delivered: delivered.promise,
    release: () => released.resolve(),
  };
}
