import type { PageResponse, WebContext, WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenHydrated } from "../../../e2e/pending.ts";
import { quietFor } from "./quiet-window.ts";
import { remoteName, remoteNames, trackRemote } from "./tracking.ts";

const QUIET_MS = 1500;

export interface LoadedScreen {
  /** Names of the remote requests `act` causes, once `shown` holds and a quiet window has passed. */
  remoteRequestsOf(act: () => Promise<unknown>, shown: () => Promise<void>): Promise<string[]>;
}

/**
 * Opens `path` and waits until the app has hydrated and has sent each remote request in `due`.
 * `data-hydrated` alone does not cover a live query opened in an effect: that request can follow
 * the marker, and would then be counted as caused by the test's own action. Requests are counted
 * per context, not per screen, so `context` must hold only `screen`; open a second one with `launch`.
 */
export async function openLoaded(
  context: WebContext,
  screen: WebScreen,
  path: string,
  due: readonly string[],
): Promise<LoadedScreen> {
  const sent = due.map((name) => context.waitForRequest((r) => remoteName(r.url) === name));
  await Promise.all([screen.navigate(path, { waitUntil: "load" }), ...sent]);
  await whenHydrated(screen);
  return { remoteRequestsOf: (act, shown) => remoteRequestsOf(context, act, shown) };
}

/**
 * Opens `path` and waits until the app has hydrated and each remote read in `reads` has been
 * answered, so a check of the content afterwards spends its time on the rendering only.
 */
export async function openAnswered(
  context: WebContext,
  screen: WebScreen,
  path: string,
  reads: readonly string[],
): Promise<void> {
  const answers = reads.map(async (name) => {
    const answer = await context.waitForResponse((r) => remoteName(r.url) === name);
    await (name.startsWith("resolve") ? expectBatchResolved(name, answer) : answer.text());
  });
  await Promise.all([screen.navigate(path, { waitUntil: "load" }), ...answers]);
  await whenHydrated(screen);
}

/**
 * A failed batch leaves its chips as plain labels, which a check of the page cannot tell from chips
 * that are late. Kit answers 200 either way: `data` is a flat devalue array of every value in it,
 * where a failed chip has the type `error`.
 */
async function expectBatchResolved(name: string, answer: PageResponse): Promise<void> {
  const body: unknown = JSON.parse(await answer.text());
  expect(body, `the ${name} batch succeeded`).toMatchObject({ type: "result" });
  const data: unknown = Reflect.get(Object(body), "data");
  expect(JSON.parse(String(data)), `every chip of the ${name} batch resolved`).not.toContain(
    "error",
  );
}

/** `LoadedScreen.remoteRequestsOf` for a page the test reached by its own steps. */
export async function remoteRequestsOf(
  context: WebContext,
  act: () => Promise<unknown>,
  shown: () => Promise<void>,
): Promise<string[]> {
  const tracker = await trackRemote(context);
  try {
    await act();
    await shown();
    await quietFor(QUIET_MS, "no remote request after the action shows its result");
    return remoteNames(tracker);
  } finally {
    await tracker.stop();
  }
}
