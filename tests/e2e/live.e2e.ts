import { expect, test, type Page, type Request } from "@playwright/test";
import {
  bumpFixture,
  editFixture,
  liveSubscribers,
  removeFixture,
  resetFixture,
  saveDraft,
  seedProject,
  setAttention,
  whenShortcutScope,
} from "./support/fixture.ts";
import { openLoaded } from "./support/loaded-page.ts";
import { quietFor } from "./support/quiet.ts";

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

const dialogs = (page: Page) => page.getByRole("dialog");
const top = (page: Page) => dialogs(page).last();
const banner = (page: Page) => top(page).getByText("Content changed");

test("badge updates live", async ({ page }) => {
  const id = await seedProject(page);
  await setAttention(page, id, 1);
  await page.goto(`/projects/${id}`);
  await expect(page.getByText("1 waiting for you")).toBeVisible();
  await setAttention(page, id, 2);
  await expect(page.getByText("2 waiting for you")).toBeVisible();
});

test("update arrives without polling", async ({ page }) => {
  await openLoaded(page, "/?d=fixture:lv1", ["connectionsVersion", "watchItems"]);
  await expect(top(page).locator("h2", { hasText: "Fixture lv1" })).toBeVisible();
  await expect.poll(() => liveSubscribers(page)).toBeGreaterThanOrEqual(1);
  await bumpFixture(page, "lv1");
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await expect(banner(page)).toBeVisible();
  // After the bump command returned, the update came over the open stream: no remote request.
  expect(urls.filter((u) => u.includes("/_app/remote/"))).toEqual([]);
});

test("mutation reconnects live queries", async ({ page }) => {
  await page.goto("/?d=fixture:lv2");
  await expect(top(page).locator("h2", { hasText: "Fixture lv2" })).toBeVisible();
  await editFixture(page, "lv2");
  await expect(banner(page)).toBeVisible();
});

test("stream released after the page closes", async ({ page, context }) => {
  await page.goto("/");
  // Let streams of earlier tests' pages finish releasing before taking the baseline.
  let baseline = await liveSubscribers(page);
  await expect
    .poll(
      async () => {
        const now = await liveSubscribers(page);
        const settled = now === baseline;
        baseline = now;
        return settled;
      },
      { intervals: [300] },
    )
    .toBe(true);
  const other = await context.newPage();
  await other.goto("/?d=fixture:lv3");
  await expect(top(other).locator("h2", { hasText: "Fixture lv3" })).toBeVisible();
  await expect.poll(() => liveSubscribers(page)).toBeGreaterThan(baseline);
  await other.close();
  await expect.poll(() => liveSubscribers(page), { timeout: 5000 }).toBeLessThanOrEqual(baseline);
});

test("banner on change", async ({ page }) => {
  await page.goto("/?d=fixture:lv4");
  await expect(top(page).locator("h2", { hasText: "Fixture lv4" })).toBeVisible();
  await expect(top(page).getByRole("button", { name: "Submit" })).toBeEnabled();
  await bumpFixture(page, "lv4");
  await expect(banner(page)).toBeVisible();
  await expect(top(page).getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(top(page).getByRole("button", { name: "Submit" })).toBeDisabled();
});

test("item removed while open", async ({ page }) => {
  await page.goto("/?d=fixture:lv5");
  await expect(top(page).locator("h2", { hasText: "Fixture lv5" })).toBeVisible();
  await removeFixture(page, "lv5");
  await expect(banner(page)).toBeVisible();
  await top(page).getByRole("button", { name: "Reload" }).click();
  await expect(top(page).getByText("Not found")).toBeVisible();
  await expect(top(page)).toContainText("lv5");
});

test("reload clears the banner", async ({ page }) => {
  await page.goto("/?d=fixture:lv6");
  const version = top(page).getByTestId("version");
  await expect(version).toHaveText("0");
  await bumpFixture(page, "lv6");
  await expect(banner(page)).toBeVisible();
  await top(page).getByRole("button", { name: "Reload" }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect(version).toHaveText("1");
  await expect(top(page).getByRole("button", { name: "Submit" })).toBeEnabled();
});

test("top dialog scope only", async ({ page }) => {
  await page.goto("/?d=fixture:lv7&d=fixture:lv8");
  await expect(dialogs(page)).toHaveCount(2);
  await whenShortcutScope(page, "fixture:lv8");
  await page.locator("body").press("r");
  await expect(top(page).getByText("r pressed: 1")).toBeVisible();
  await expect(dialogs(page).first().getByText("r pressed: 0")).toBeAttached();
});

test("typing does not trigger shortcuts", async ({ page }) => {
  await page.goto("/?d=fixture:lv9");
  const notes = top(page).getByLabel("Notes");
  await notes.click();
  await page.keyboard.type("rr");
  await expect(notes).toHaveValue("rr");
  await expect(top(page).getByText("r pressed: 0")).toBeVisible();
});

test("eight stacked dialogs keep the app responsive", async ({ page }) => {
  // Live streams are the remote requests whose response has not finished.
  const open = new Set<Request>();
  page.on("request", (r) => {
    // The first-run steps on `/` hold their own connections stream; only the dialog streams count.
    if (r.url().includes("/_app/remote/") && !r.url().includes("connectionsVersion")) open.add(r);
  });
  page.on("requestfinished", (r) => open.delete(r));
  page.on("requestfailed", (r) => open.delete(r));
  const ids = Array.from({ length: 8 }, (_, n) => `st${n}`);
  await page.goto(`/?${ids.map((id) => `d=fixture:${id}`).join("&")}`);
  await expect(dialogs(page)).toHaveCount(8);
  await expect(top(page).locator("h2", { hasText: "Fixture st7" })).toBeVisible();
  await expect.poll(() => liveSubscribers(page)).toBeGreaterThanOrEqual(8);
  // One stream for the whole stack (the root page has no badge stream).
  await expect.poll(() => open.size).toBeLessThanOrEqual(1);
  await saveDraft(page, "fixture:st7", { notes: "still responsive" });
  await bumpFixture(page, "st7");
  await expect(banner(page)).toBeVisible();
  await bumpFixture(page, "st0");
  await expect(dialogs(page).first().getByText("Content changed")).toBeAttached();
});

test("dialog deeper than 32 shows content changed", async ({ page }) => {
  const ids = Array.from({ length: 34 }, (_, n) => `dp${n}`);
  await page.goto(`/?${ids.map((id) => `d=fixture:${id}`).join("&")}`);
  await expect(dialogs(page)).toHaveCount(34);
  const bottom = dialogs(page).first();
  await expect(bottom.getByTestId("version")).toHaveText("0");
  await expect.poll(() => liveSubscribers(page)).toBeGreaterThanOrEqual(34);
  await bumpFixture(page, "dp0");
  // The stream that watches the bottom dialog flags it while it is still covered.
  await expect(bottom.getByText("Content changed")).toBeAttached();
  await top(page).getByRole("link", { name: "Fixture dp0" }).click();
  await expect(dialogs(page)).toHaveCount(1);
  await expect(banner(page)).toBeVisible();
});

test("superseded stack streams are released", async ({ page }) => {
  await page.goto("/?d=fixture:ss1&d=fixture:ss2&d=fixture:ss3");
  await expect(dialogs(page)).toHaveCount(3);
  await expect.poll(() => liveSubscribers(page)).toBe(3);
  // Closing the top dialog opens a stream for the two left; the one for three must be released.
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(2);
  await expect.poll(() => liveSubscribers(page)).toBe(2);
  // No reconnect loop after a supersede: the count stays put over a settle window.
  await quietFor(page, 2000, "no reconnect loop after a superseded stream");
  expect(await liveSubscribers(page)).toBe(2);
  // Closing every dialog releases the last stream too.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/d=fixture%3Ass1$/);
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/d=/);
  await expect(page.locator("html[data-shortcuts-scope]")).toHaveCount(0);
  await expect.poll(() => liveSubscribers(page)).toBe(0);
  await quietFor(page, 2000, "no stream reopens after the last dialog closes");
  expect(await liveSubscribers(page)).toBe(0);
});

/** Counts `watchItems` requests of the page until `settle` ms pass without a new one. */
async function watchRequests(page: Page, requests: string[], settle = 1500): Promise<number> {
  let last = -1;
  while (requests.length !== last) {
    last = requests.length;
    await quietFor(page, settle, "no new watchItems request while the streams settle");
  }
  return requests.length;
}

test("superseded streams are not reconnected in a loop", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/_app/remote/") && r.url().includes("watchItems")) {
      requests.push(r.url());
    }
  });
  await page.goto("/?d=fixture:rs1");
  await top(page)
    .getByRole("button", { name: /Spec rs1/ })
    .click();
  await expect(dialogs(page)).toHaveCount(2);
  const afterChange = await watchRequests(page, requests);
  expect(afterChange).toBeGreaterThan(0);
  // A further settle window brings no new request: the ended streams stay ended.
  await quietFor(page, 3000, "ended streams stay ended after a change");
  expect(requests.length).toBe(afterChange);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(0);
  const afterClose = await watchRequests(page, requests);
  expect(afterClose - afterChange).toBeLessThanOrEqual(2);
  await quietFor(page, 3000, "ended streams stay ended after the dialogs close");
  expect(requests.length).toBe(afterClose);
});

test("server rendering a deep link claims no stream", async ({ page }) => {
  await page.goto("/");
  let baseline = await liveSubscribers(page);
  await expect
    .poll(
      async () => {
        const now = await liveSubscribers(page);
        const settled = now === baseline;
        baseline = now;
        return settled;
      },
      { intervals: [300] },
    )
    .toBe(true);
  const response = await page.request.get("/?d=fixture:ssr1&d=fixture:ssr2");
  expect(response.ok()).toBe(true);
  await quietFor(page, 1000, "a server-rendered deep link claims no stream");
  expect(await liveSubscribers(page)).toBe(baseline);
});
