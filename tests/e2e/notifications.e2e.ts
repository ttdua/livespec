import { expect, test, type Page } from "@playwright/test";
import {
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

type Permission = "granted" | "denied" | "default" | "unsupported";

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

/** Replaces `Notification` (and the permissions query) with a recorder before the app loads. */
async function stubNotification(page: Page, permission: Permission): Promise<void> {
  await page.addInitScript((initial: Permission) => {
    const w: Record<string, unknown> = Object.assign(window);
    if (initial === "unsupported") {
      Reflect.deleteProperty(window, "Notification");
      return;
    }
    const notes: unknown[] = [];
    w.__notes = notes;
    const state = { permission: initial };
    class FakeNotification {
      static get permission() {
        return state.permission;
      }
      static requestPermission() {
        state.permission = "granted";
        return Promise.resolve("granted");
      }
      title: string;
      body: string;
      tag: string;
      onclick: (() => void) | null = null;
      constructor(title: string, options?: { body?: string; tag?: string }) {
        this.title = title;
        this.body = options?.body ?? "";
        this.tag = options?.tag ?? "";
        notes.push(this);
      }
    }
    Object.defineProperty(window, "Notification", { value: FakeNotification, configurable: true });
    Object.defineProperty(navigator, "permissions", {
      value: { query: () => Promise.reject(new Error("stubbed")) },
      configurable: true,
    });
  }, permission);
}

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
  expect(new URL(page.url()).searchParams.getAll("d")).toHaveLength(before + 1);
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

for (const permission of ["denied", "default"] as const) {
  test(`No permission, no feed (${permission})`, async ({ page }) => {
    await stubNotification(page, permission);
    const urls: string[] = [];
    page.on("request", (r) => urls.push(r.url()));
    const id = await seedProject(page);
    await page.goto(`/projects/${id}`);
    await expect(
      page.getByText(
        permission === "denied" ? "Notifications blocked by the browser" : "Turn on notifications",
      ),
    ).toBeVisible();
    await seedWaitingRequest(page, row(id, "r4"));
    await page.waitForTimeout(1000);
    expect(urls.filter((u) => u.includes("newlyWaiting"))).toEqual([]);
    expect(await notes(page)).toEqual([]);
  });
}

test("No notification support", async ({ page }) => {
  await stubNotification(page, "unsupported");
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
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
