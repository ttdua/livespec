import { expect, type Page, type Response } from "@playwright/test";
import { remoteName } from "./chat.ts";
import { whenHydrated } from "./fixture.ts";
import { quietFor } from "./quiet.ts";

const QUIET_MS = 1500;

export interface LoadedPage {
  /** Names of the remote requests `act` causes, once `shown` holds and a quiet window has passed. */
  remoteRequestsOf(act: () => Promise<void>, shown: () => Promise<void>): Promise<string[]>;
}

/**
 * Opens `path` and waits until the app has hydrated and has sent each remote request in `due`.
 * `data-hydrated` alone does not cover a live query opened in an effect: that request can follow
 * the marker, and would then be counted as caused by the test's own action.
 */
export async function openLoaded(
  page: Page,
  path: string,
  due: readonly string[],
): Promise<LoadedPage> {
  const sent = due.map((name) => page.waitForRequest((r) => remoteName(r.url()) === name));
  await Promise.all([page.goto(path), ...sent]);
  await whenHydrated(page);
  return { remoteRequestsOf: (act, shown) => remoteRequestsOf(page, act, shown) };
}

/**
 * Opens `path` and waits until the app has hydrated and each remote read in `reads` has been
 * answered, so a check of the content afterwards spends its time on the rendering only.
 */
export async function openAnswered(
  page: Page,
  path: string,
  reads: readonly string[],
): Promise<void> {
  const answers = reads.map(async (name) => {
    const answer = await page.waitForResponse((r) => remoteName(r.url()) === name);
    await (name.startsWith("resolve") ? expectBatchResolved(name, answer) : answer.finished());
  });
  await Promise.all([page.goto(path), ...answers]);
  await whenHydrated(page);
}

/**
 * A failed batch leaves its chips as plain labels, which a check of the page cannot tell from chips
 * that are late. Kit answers 200 either way: `data` is a flat devalue array of every value in it,
 * where a failed chip has the type `error`.
 */
async function expectBatchResolved(name: string, answer: Response): Promise<void> {
  const body: unknown = await answer.json();
  expect(body, `the ${name} batch succeeded`).toMatchObject({ type: "result" });
  const data: unknown = Reflect.get(Object(body), "data");
  expect(JSON.parse(String(data)), `every chip of the ${name} batch resolved`).not.toContain(
    "error",
  );
}

async function remoteRequestsOf(
  page: Page,
  act: () => Promise<void>,
  shown: () => Promise<void>,
): Promise<string[]> {
  const names: string[] = [];
  const onRequest = (r: { url(): string }) => {
    const name = remoteName(r.url());
    if (name !== undefined) names.push(name);
  };
  page.on("request", onRequest);
  try {
    await act();
    await shown();
    await quietFor(page, QUIET_MS, "no remote request after the action shows its result");
    return names;
  } finally {
    page.off("request", onRequest);
  }
}
