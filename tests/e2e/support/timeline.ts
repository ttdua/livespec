import { expect, type Locator, type Page } from "@playwright/test";
import { remoteName } from "./chat.ts";
import { whenHydrated } from "./fixture.ts";

export const TIMELINE_REMOTE = "/src/lib/features/timelines/remote/timelines.remote.ts";

/** The topmost dialog of the stack. */
export const topDialog = (page: Page): Locator => page.getByRole("dialog").last();

/** A named group of the top dialog: `Actions`, `Sessions`, `Dependencies` and so on. */
export const dialogGroup = (page: Page, name: string): Locator =>
  topDialog(page).getByRole("group", { name, exact: true });

export const timelineList = (page: Page): Locator =>
  topDialog(page).getByRole("list", { name: "Timeline", exact: true });

export const actionButton = (page: Page, name: string): Locator =>
  dialogGroup(page, "Actions").getByRole("button", { name, exact: true });

/** Opens the dialog by its deep link and waits until its title is shown and the app has hydrated. */
export async function openDialog(
  page: Page,
  kind: "change" | "shaping" | "session",
  id: string | undefined,
): Promise<void> {
  if (id === undefined) throw new Error(`no seeded ${kind}`);
  await page.goto(`/?d=${kind}:${id}`);
  await whenHydrated(page);
  await expect(topDialog(page).locator("h2").last()).toBeVisible();
}

export interface Gate {
  /** Resolves once the first request is held. */
  readonly reached: Promise<void>;
  /** The requests of the remote function seen so far. */
  count(): number;
  release(): void;
}

/** Keeps requests of the remote `name` from reaching the server until `release()`. */
export async function gateRequests(page: Page, name: string): Promise<Gate> {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let count = 0;
  await page.route(
    (url) => remoteName(url.href) === name,
    async (route) => {
      count++;
      reached.resolve();
      await released.promise;
      await route.continue();
    },
  );
  return { reached: reached.promise, count: () => count, release: () => released.resolve() };
}

/** Fails the next request of the remote `name`; later ones pass. */
export async function failNext(page: Page, name: string): Promise<void> {
  await page.route(
    (url) => remoteName(url.href) === name,
    (route) => route.abort(),
    { times: 1 },
  );
}

/** The HTTP status the remote rejects with when called from the page, or 0 when it resolves. */
export async function remoteStatus(page: Page, name: string, arg: unknown): Promise<number> {
  await whenHydrated(page);
  return page.evaluate(
    async (call: { module: string; name: string; arg: unknown }): Promise<number> => {
      const loaded: unknown = await import(call.module);
      const fn: unknown = Reflect.get(Object(loaded), call.name);
      if (typeof fn !== "function") throw new Error(`${call.name} is not exported`);
      try {
        await Reflect.apply(fn, undefined, [call.arg]);
        return 0;
      } catch (cause) {
        const status: unknown = Reflect.get(Object(cause), "status");
        return typeof status === "number" ? status : -1;
      }
    },
    { module: TIMELINE_REMOTE, name, arg },
  );
}
