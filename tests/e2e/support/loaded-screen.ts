import type { WebContext, WebScreen } from "@e2e-dev/web";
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

async function remoteRequestsOf(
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
