import type { WebContext, WebScreen } from "@e2e-dev/web";
import { expect, type Locator } from "e2e";
import { whenHydrated, whenLoaded } from "../../../e2e/pending.ts";
import { statusOf, type RemoteArg } from "./remote-bridge.ts";

const TIMELINE_REMOTE = "/src/lib/features/timelines/remote/timelines.remote.ts";

type TimelineKind = "change" | "shaping" | "session";

/** The topmost dialog of the stack. */
export const topDialog = (screen: WebScreen): Locator => screen.getByRole("dialog").last();

/** A named group of the top dialog: `Actions`, `Sessions`, `Dependencies` and so on. */
export const dialogGroup = (screen: WebScreen, name: string): Locator =>
  topDialog(screen).getByRole("group", { name, exact: true });

/** A named list of the top dialog: `Timeline`, `Activity`, `Inputs` or `Thread`. */
export const dialogList = (screen: WebScreen, name: string): Locator =>
  topDialog(screen).getByRole("list", { name, exact: true });

export const timelineList = (screen: WebScreen): Locator => dialogList(screen, "Timeline");

export const activityRows = (screen: WebScreen): Locator =>
  dialogList(screen, "Activity").getByRole("listitem");

export const actionButton = (screen: WebScreen, name: string): Locator =>
  dialogGroup(screen, "Actions").getByRole("button", { name, exact: true });

/** The status line under the title of a change or Shaping dialog. */
export const statusLine = (screen: WebScreen): Locator =>
  screen.locator("h2 + p", { within: topDialog(screen) }).last();

/** The title inside the top dialog; its accessible title is a hidden heading before it. */
export const dialogTitle = (screen: WebScreen): Locator =>
  screen.locator("h2", { within: topDialog(screen) }).last();

/** Opens the dialog by its deep link and waits until the app has hydrated and shows its title. */
export async function openDialog(screen: WebScreen, kind: TimelineKind, id: string): Promise<void> {
  await screen.navigate(`/?d=${kind}:${id}`);
  await whenHydrated(screen);
  await expect(dialogTitle(screen)).toBeVisible();
}

/** `openDialog`, then waits for its reads, so an agent step records only its own effect. */
export async function openLoadedDialog(
  screen: WebScreen,
  kind: TimelineKind,
  id: string,
): Promise<void> {
  await openDialog(screen, kind, id);
  const content = kind === "session" ? "Inputs" : "Timeline";
  await expect(
    topDialog(screen).getByRole("heading", { name: content, exact: true }),
  ).toBeVisible();
  await whenLoaded(screen);
}

/** Matches the requests of the remote function `name`. */
const remoteRoute = (name: string): RegExp => new RegExp(`/_app/remote/[^/]+/${name}(?![A-Za-z])`);

export interface Gate {
  /** Resolves once the first request is held. */
  readonly reached: Promise<void>;
  release(): void;
}

/** Keeps requests of the remote `name` from reaching the server until `release()`. */
export async function gateRequests(context: WebContext, name: string): Promise<Gate> {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  await context.route(remoteRoute(name), async (route) => {
    reached.resolve();
    await released.promise;
    await route.continue();
  });
  return { reached: reached.promise, release: () => released.resolve() };
}

/** Fails the next request of the remote `name`; later ones go to the routes set before, if any. */
export async function failNext(context: WebContext, name: string): Promise<void> {
  await context.route(remoteRoute(name), (route) => route.abort(), { times: 1 });
}

/** Fails every request of the remote `name`. */
export async function failAll(context: WebContext, name: string): Promise<void> {
  await context.route(remoteRoute(name), (route) => route.abort());
}

/** Holds each request of the remote `name` until `before` resolves. */
export async function delayUntil(
  context: WebContext,
  name: string,
  before: () => Promise<unknown>,
): Promise<void> {
  await context.route(remoteRoute(name), async (route) => {
    await before();
    await route.continue();
  });
}

/** The status the timeline remote `name` rejects with when called from the page, 0 when it resolves. */
export const timelineStatus = (screen: WebScreen, name: string, arg: RemoteArg): Promise<number> =>
  statusOf(screen, TIMELINE_REMOTE, name, arg);
