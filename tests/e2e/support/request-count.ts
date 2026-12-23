import { expect, type Browser, type Page } from "@playwright/test";
import { whenHydrated } from "./fixture.ts";

const QUIET_MS = 1000;
const QUIET_SAMPLES = 3;
const QUIET_TIMEOUT_MS = 30_000;

interface Measure {
  path: string;
  /** Resolves once the page shows the content under test. */
  ready: (page: Page) => Promise<void>;
  /** Service calls made so far, read through the setup page. */
  serviceCalls: (setup: Page) => Promise<number>;
}

/** Resolves once `count()` has not changed over several samples in a row. */
export async function untilQuiet(count: () => number): Promise<void> {
  let seen = -1;
  let stable = 0;
  await expect
    .poll(
      async () => {
        const now = count();
        stable = now === seen ? stable + 1 : 0;
        seen = now;
        return stable;
      },
      { intervals: [QUIET_MS], timeout: QUIET_TIMEOUT_MS },
    )
    .toBeGreaterThanOrEqual(QUIET_SAMPLES);
}

/**
 * Opens `path` in a fresh context; returns the `/_app/remote/` requests (streams included) and the
 * service calls made since. Streams never go idle: quiet means no new remote request over several
 * samples in a row.
 */
export async function measureRequests(
  browser: Browser,
  setup: Page,
  opts: Measure,
): Promise<{ requests: number; serviceCalls: number }> {
  const before = await opts.serviceCalls(setup);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const urls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_app/remote/")) urls.push(r.url());
    });
    await page.goto(opts.path);
    await whenHydrated(page);
    await opts.ready(page);
    await untilQuiet(() => urls.length);
    return { requests: urls.length, serviceCalls: (await opts.serviceCalls(setup)) - before };
  } finally {
    await context.close();
  }
}
