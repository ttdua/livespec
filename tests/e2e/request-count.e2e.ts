import { expect, test, type Browser, type Page } from "@playwright/test";
import { fixtureLoads, resetFixture, setRelatedRows } from "./support/fixture.ts";

const ID = "rc";
const QUIET_MS = 1000;
const QUIET_SAMPLES = 3;

/** Opens the dialog in a fresh context; returns remote requests (streams included) and `load` calls. */
async function measure(browser: Browser, setup: Page, count: number) {
  await resetFixture(setup);
  await setRelatedRows(setup, ID, count);
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:4399" });
  try {
    const page = await context.newPage();
    const urls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_app/remote/")) urls.push(r.url());
    });
    await page.goto(`/?d=fixture:${ID}`);
    const dialog = page.getByRole("dialog").last();
    await expect(dialog.locator("h2", { hasText: `Fixture ${ID}` })).toBeVisible();
    await expect(dialog.getByText(`Work ${ID} ${count}`, { exact: true })).toBeVisible();
    // Streams never go idle: quiet means no new remote request over several samples in a row.
    let seen = -1;
    let stable = 0;
    await expect
      .poll(
        async () => {
          stable = urls.length === seen ? stable + 1 : 0;
          seen = urls.length;
          return stable;
        },
        { intervals: [QUIET_MS], timeout: 30_000 },
      )
      .toBeGreaterThanOrEqual(QUIET_SAMPLES);
    return { requests: urls.length, loads: await fixtureLoads(setup) };
  } finally {
    await context.close();
  }
}

test("a dialog makes the same requests for 1 and 20 related rows", async ({ browser, page }) => {
  await page.goto("/");
  const one = await measure(browser, page, 1);
  const twenty = await measure(browser, page, 20);
  expect(one.requests).toBeGreaterThan(0);
  expect(one.loads).toBeGreaterThan(0);
  expect(twenty).toEqual(one);
});
