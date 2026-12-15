import { expect, test, type Page } from "@playwright/test";
import { stubNotification } from "./support/notification-stub.ts";
import {
  feedActive,
  navigateInApp,
  newlyWaitingStatus,
  resetFixture,
  seedProject,
  seedWaitingRequest,
  setAttention,
} from "./support/fixture.ts";

interface Note {
  title: string;
  body: string;
  tag: string;
}

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

const notes = (page: Page): Promise<Note[]> =>
  page.evaluate(() => {
    const raw: unknown = Reflect.get(window, "__notes");
    if (!Array.isArray(raw)) return [];
    return raw.map((n: Note) => ({ title: n.title, body: n.body, tag: n.tag }));
  });

const row = (projectId: string, requestId: string) => ({
  projectId,
  requestId,
  ask: `Ask of ${requestId}`,
  whyNow: `Why now ${requestId}`,
});

test("Granted permission shows the notification", async ({ page }) => {
  await stubNotification(page, "granted");
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await expect(page.getByText("Notifications on")).toBeVisible();
  await seedWaitingRequest(page, row(id, "r1"));
  await expect
    .poll(() => notes(page))
    .toEqual([{ title: "Ask of r1", body: "Why now r1", tag: "request:r1:1" }]);
});

test("Clicking a browser notification opens the dialog", async ({ page }) => {
  await stubNotification(page, "granted");
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await expect(page.getByText("Notifications on")).toBeVisible();
  await seedWaitingRequest(page, row(id, "r2"));
  await expect.poll(async () => (await notes(page)).length).toBe(1);
  const before = new URL(page.url()).searchParams.getAll("d").length;
  await page.evaluate(() => {
    const raw: unknown = Reflect.get(window, "__notes");
    if (!Array.isArray(raw)) throw new Error("no notes");
    const [first]: { onclick: (() => void) | null }[] = raw;
    first?.onclick?.();
  });
  await expect.poll(() => new URL(page.url()).searchParams.getAll("d").at(-1)).toBe("request:r2");
  await expect.poll(() => new URL(page.url()).searchParams.getAll("d").length).toBe(before + 1);
});

test("Asking for permission", async ({ page }) => {
  await stubNotification(page, "default");
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByText("Notifications on")).toBeVisible();
  await seedWaitingRequest(page, row(id, "r3"));
  await expect.poll(async () => (await notes(page)).map((n) => n.tag)).toEqual(["request:r3:1"]);
});

const feedRequests = (urls: string[]) => urls.filter((u) => u.includes("newlyWaiting"));

test("Feed requests are observable with granted permission", async ({ page }) => {
  await stubNotification(page, "granted");
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await expect.poll(() => feedRequests(urls).length).toBeGreaterThan(0);
});

for (const permission of ["denied", "default"] as const) {
  test(`No permission, no feed (${permission})`, async ({ page }) => {
    await stubNotification(page, permission);
    const urls: string[] = [];
    page.on("request", (r) => urls.push(r.url()));
    const id = await seedProject(page);
    await seedWaitingRequest(page, row(id, "r4"));
    await page.goto(`/projects/${id}`);
    await expect(
      permission === "denied"
        ? page.getByText("Notifications blocked by the browser")
        : page.getByRole("button", { name: "Turn on notifications" }),
    ).toBeVisible();
    await expect(page.getByText("1 waiting for you")).toBeVisible();
    await expect(page).toHaveTitle(/^\(1\) /);
    expect(feedRequests(urls)).toEqual([]);
    expect(await notes(page)).toEqual([]);
  });
}

test("No notification support", async ({ page }) => {
  await stubNotification(page, "unsupported");
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const text of [
    "Turn on notifications",
    "Notifications on",
    "Notifications blocked by the browser",
  ]) {
    await expect(page.getByText(text)).toHaveCount(0);
  }
});

test("No prefix at zero", async ({ page }) => {
  await stubNotification(page, "granted");
  const id = await seedProject(page);
  await setAttention(page, id, 1);
  await page.goto(`/projects/${id}`);
  await expect(page).toHaveTitle(/^\(1\) /);
  await setAttention(page, id, 0);
  await expect(page).not.toHaveTitle(/^\(/);
});

test("Unknown project feed", async ({ page }) => {
  await page.goto("/");
  expect(await newlyWaitingStatus(page, "bad id")).toBe(404);
});

test("Leaving the project screen hands back at once", async ({ page }) => {
  await stubNotification(page, "granted");
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await expect(page.getByText("Notifications on")).toBeVisible();
  await expect.poll(() => feedActive(page, id)).toBe(true);
  await navigateInApp(page, "/settings");
  await expect(page).toHaveURL(/\/settings/);
  await expect.poll(() => feedActive(page, id), { timeout: 3000 }).toBe(false);
});
