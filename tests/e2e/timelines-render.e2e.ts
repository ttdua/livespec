import { expect, test, type Locator, type Page } from "@playwright/test";
import { remoteName } from "./support/chat.ts";
import { driveSession, driveShaping, resetFixture, seedTimeline } from "./support/fixture.ts";
import { untilQuiet } from "./support/request-count.ts";
import {
  actionButton,
  dialogGroup,
  failNext,
  gateRequests,
  openDialog,
  timelineList,
  topDialog,
} from "./support/timeline.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

const activity = (page: Page) =>
  topDialog(page).getByRole("list", { name: "Activity", exact: true });
const olderButton = (page: Page) => topDialog(page).getByRole("button", { name: "Load older" });

test("Markup in agent output", async ({ page }) => {
  const markup = "<img src=x onerror=alert(1)>";
  const alerts: string[] = [];
  page.on("dialog", (d) => {
    alerts.push(d.message());
    void d.dismiss();
  });
  const { ids } = await seedTimeline(page, "idle");
  await openDialog(page, "session", ids["main"]);
  await driveSession(page, ids["main"] ?? "", [
    { kind: "start-turn" },
    { kind: "message", text: markup },
    { kind: "tool-call", name: "bash", status: "completed", output: markup },
  ]);
  await expect(activity(page)).toContainText(markup);
  await activity(page).getByRole("button", { name: /bash/ }).click();
  await expect(dialogGroup(page, "Output")).toContainText(markup);
  await expect(page.locator("img[src=x]")).toHaveCount(0);
  expect(alerts).toEqual([]);
});

/** The element that scrolls the activity list. */
const scroller = (page: Page) => activity(page).locator("xpath=../..");

const fromEnd = (list: Locator) =>
  list.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop));

/** Scrolls as the reader does; resolves once the app has handled the scroll event. */
const scrollTo = (list: Locator, top: number) =>
  list.evaluate(
    (el, position) =>
      new Promise<void>((done) => {
        el.addEventListener("scroll", () => done(), { once: true });
        el.scrollTop = position;
      }),
    top,
  );

/** Resolves after a whole frame: the resize observers of what is shown now have run. */
const frameDone = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );

const topOf = (row: Locator) => row.evaluate((el) => Math.round(el.getBoundingClientRect().top));

test("Older activity loads on request: the reader keeps their place", async ({ page }) => {
  const { ids } = await seedTimeline(page, "activity");
  await openDialog(page, "session", ids["main"]);
  const rows = activity(page).getByRole("listitem");
  await expect(rows).toHaveCount(50);
  await expect.poll(() => fromEnd(scroller(page))).toBeLessThanOrEqual(1);
  await scrollTo(scroller(page), 0);
  const first = await rows.first().elementHandle();
  const where = () => first.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const before = await where();
  await olderButton(page).click();
  await expect(rows).toHaveCount(100);
  await expect.poll(async () => Math.abs((await where()) - before)).toBeLessThanOrEqual(1);
});

const arrival = (text: string) => ({ kind: "message" as const, text: `${text}\n`.repeat(8) });

test("Activity arrives live: the list follows at the end", async ({ page }) => {
  const { ids } = await seedTimeline(page, "activity");
  await openDialog(page, "session", ids["main"]);
  await expect(activity(page).getByRole("listitem")).toHaveCount(50);
  await expect.poll(() => fromEnd(scroller(page))).toBeLessThanOrEqual(1);
  await driveSession(page, ids["main"] ?? "", [{ kind: "start-turn" }, arrival("followed")]);
  await expect(activity(page)).toContainText("followed");
  await expect.poll(() => fromEnd(scroller(page))).toBeLessThanOrEqual(1);
});

test("Activity arrives live: a reader who scrolled up stays", async ({ page }) => {
  const { ids } = await seedTimeline(page, "activity");
  await openDialog(page, "session", ids["main"]);
  const rows = activity(page).getByRole("listitem");
  await expect(rows).toHaveCount(50);
  await expect.poll(() => fromEnd(scroller(page))).toBeLessThanOrEqual(1);
  await scrollTo(scroller(page), 200);
  const seen = rows.nth(10);
  const before = await topOf(seen);
  await driveSession(page, ids["main"] ?? "", [{ kind: "start-turn" }, arrival("unseen")]);
  await expect(activity(page)).toContainText("unseen");
  await frameDone(page);
  expect(await topOf(seen)).toBe(before);
  expect(await fromEnd(scroller(page))).toBeGreaterThan(1);
});

/** Activates the focused button by keyboard, as the reader who has the focus there does. */
async function press(page: Page, button: Locator): Promise<void> {
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
}

test("Older activity loads on request: focus stays when the button goes", async ({ page }) => {
  const { ids } = await seedTimeline(page, "activity");
  await openDialog(page, "session", ids["main"]);
  const rows = activity(page).getByRole("listitem");
  await expect(rows).toHaveCount(50);
  await press(page, olderButton(page));
  await expect(rows).toHaveCount(100);
  await press(page, olderButton(page));
  await expect(olderButton(page)).toHaveCount(0);
  await expect(topDialog(page).getByRole("heading", { name: "Activity" })).toBeFocused();
});

test("Interrupt stops the turn: focus stays when the button goes", async ({ page }) => {
  const { ids } = await seedTimeline(page, "running");
  await openDialog(page, "change", ids["per-ip-cap"]);
  await press(page, actionButton(page, "Interrupt"));
  await expect(actionButton(page, "Interrupt")).toHaveCount(0);
  await expect(dialogGroup(page, "Actions")).toBeFocused();
});

test("Stop closes the subagent: focus stays when the button goes", async ({ page }) => {
  const { ids } = await seedTimeline(page, "running");
  await openDialog(page, "session", ids["scout"]);
  await press(page, actionButton(page, "Stop"));
  await expect(topDialog(page).getByRole("button", { name: "Confirm" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(topDialog(page).getByRole("button", { name: "Stop" })).toHaveCount(0);
  await expect(topDialog(page).getByRole("heading", { level: 2 }).last()).toBeFocused();
});

test("Timelines update live: a failed reload is tried again", async ({ page }) => {
  const { ids } = await seedTimeline(page, "shaping");
  const reloads: string[] = [];
  page.on("request", (r) => {
    if (remoteName(r.url()) === "getItem") reloads.push(r.url());
  });
  await openDialog(page, "shaping", ids["Rate limits"]);
  await expect(timelineList(page).getByRole("listitem").first()).toBeVisible();
  await untilQuiet(() => reloads.length);
  const opened = reloads.length;
  await failNext(page, "getItem");
  // One event, so one new version: only the retry can make the second request.
  await driveShaping(page, ids["Rate limits"] ?? "", "surveyed the rate limiter");
  await expect.poll(() => reloads.length - opened).toBe(2);
  await untilQuiet(() => reloads.length);
  expect(reloads.length - opened).toBe(2);
});

test("Timelines update live: a failed first read does not hold the dialog back", async ({
  page,
}) => {
  const { ids } = await seedTimeline(page, "shaping");
  // Every read fails: a single failure is read again at once by the live follower.
  await page.route(
    (url) => remoteName(url.href) === "getTimeline",
    (route) => route.abort(),
  );
  await openDialog(page, "shaping", ids["Rate limits"]);
  await expect(topDialog(page).getByText("Timeline unavailable")).toBeVisible();
  await expect(topDialog(page).getByRole("list", { name: "Thread" })).toContainText(
    "The survey covers it",
  );
  await expect(dialogGroup(page, "Sources")).toContainText("#12");
});

test("Interrupt stops the turn: it works while the timeline is still being read", async ({
  page,
}) => {
  const { ids } = await seedTimeline(page, "running");
  const gate = await gateRequests(page, "getTimeline");
  await openDialog(page, "change", ids["per-ip-cap"]);
  await gate.reached;
  await expect(actionButton(page, "Interrupt")).toBeVisible();
  await expect(timelineList(page)).toHaveCount(0);
  await actionButton(page, "Interrupt").click();
  await expect(actionButton(page, "Interrupt")).toHaveCount(0);
  await expect(actionButton(page, "Pause")).toBeVisible();
  gate.release();
  await expect(timelineList(page).getByRole("listitem").first()).toBeVisible();
});

test("New session for a Shaping: it works while the thread is still being read", async ({
  page,
}) => {
  const { ids } = await seedTimeline(page, "shaping-failed");
  const gate = await gateRequests(page, "getThread");
  await openDialog(page, "shaping", ids["Rate limits"]);
  await gate.reached;
  await expect(actionButton(page, "New session")).toBeVisible();
  await actionButton(page, "New session").click();
  await expect(actionButton(page, "New session")).toHaveCount(0);
  await expect(topDialog(page).getByRole("alert")).toHaveCount(0);
  await expect(topDialog(page).getByRole("heading", { name: "Thread" })).toHaveCount(0);
  gate.release();
  await expect(topDialog(page).getByRole("heading", { name: "Thread" })).toBeVisible();
});

test("Timelines update live: a slow reload hides nothing", async ({ page }) => {
  const { ids } = await seedTimeline(page, "shaping");
  await openDialog(page, "shaping", ids["Rate limits"]);
  await expect(timelineList(page).getByRole("listitem").first()).toBeVisible();
  const gate = await gateRequests(page, "getTimeline");
  await driveShaping(page, ids["Rate limits"] ?? "", "surveyed the rate limiter");
  await gate.reached;
  await frameDone(page);
  await expect(timelineList(page)).toBeVisible();
  await expect(dialogGroup(page, "Sources")).toBeVisible();
  gate.release();
  await expect(timelineList(page)).toContainText("surveyed the rate limiter");
});

test("Timelines update live: reading a failed first read again hides nothing", async ({ page }) => {
  const { ids } = await seedTimeline(page, "shaping");
  const gate = await gateRequests(page, "getTimeline");
  // Runs before the gate, so only the first read fails and the next one is held.
  await failNext(page, "getTimeline");
  await openDialog(page, "shaping", ids["Rate limits"]);
  await gate.reached;
  await frameDone(page);
  await expect(topDialog(page).getByText("Timeline unavailable")).toBeVisible();
  await expect(dialogGroup(page, "Sources")).toBeVisible();
  gate.release();
  await expect(timelineList(page).getByRole("listitem").first()).toBeVisible();
});

test("Session dialog: a failed first read of the Inputs does not hold the activity back", async ({
  page,
}) => {
  const { ids } = await seedTimeline(page, "activity");
  await page.route(
    (url) => remoteName(url.href) === "getSessionInputs",
    (route) => route.abort(),
  );
  await openDialog(page, "session", ids["main"]);
  await expect(topDialog(page).getByText("Inputs unavailable")).toBeVisible();
  await expect(activity(page).getByRole("listitem")).toHaveCount(50);
  await expect.poll(() => fromEnd(scroller(page))).toBeLessThanOrEqual(1);
});
