import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { stubNotification } from "./support/notification-recorder.ts";
import {
  feedActive,
  newlyWaitingStatus,
  seedWaitingRequest,
  setAttention,
} from "./support/notifications-seed.ts";
import { seedProject } from "./support/projects-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openSettled } from "./support/settled-page.ts";
import { remoteNames, trackRemote } from "./support/tracking.ts";

interface Note {
  title: string;
  body: string;
  tag: string;
}

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const notes = (screen: WebScreen): Promise<Note[]> =>
  screen.evaluate(() => {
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

const stack = async (screen: WebScreen): Promise<string[]> =>
  new URL(await screen.url()).searchParams.getAll("d");

/** A request seeded before the feed has taken its baseline is never notified. */
const feedReady = (screen: WebScreen, projectId: string) =>
  expect.poll(() => feedActive(screen, projectId)).toBe(true);

const notificationsOn = (screen: WebScreen) => screen.getByText("Notifications on");

test("Granted permission shows the notification", async ({ context, screen }) => {
  await stubNotification(context, "granted");
  const id = await seedProject(screen);
  await openSettled(screen, `/projects/${id}`);
  await expect(notificationsOn(screen)).toBeVisible();
  await feedReady(screen, id);
  await seedWaitingRequest(screen, row(id, "r1"));
  await expect
    .poll(() => notes(screen))
    .toEqual([{ title: "Ask of r1", body: "Why now r1", tag: "request:r1:1" }]);
});

test("Clicking a browser notification opens the dialog", async ({ context, screen }) => {
  await stubNotification(context, "granted");
  const id = await seedProject(screen);
  await openSettled(screen, `/projects/${id}`);
  await expect(notificationsOn(screen)).toBeVisible();
  await feedReady(screen, id);
  await seedWaitingRequest(screen, row(id, "r2"));
  await expect.poll(async () => (await notes(screen)).length).toBe(1);
  const before = (await stack(screen)).length;
  await screen.evaluate(() => {
    const raw: unknown = Reflect.get(window, "__notes");
    if (!Array.isArray(raw)) throw new Error("no notes");
    const [first]: { onclick: (() => void) | null }[] = raw;
    first?.onclick?.();
    return null;
  });
  await expect.poll(async () => (await stack(screen)).at(-1)).toBe("request:r2");
  await expect.poll(async () => (await stack(screen)).length).toBe(before + 1);
});

test("Asking for permission", async ({ agent, context, screen }) => {
  await stubNotification(context, "default");
  const id = await seedProject(screen);
  await openSettled(screen, `/projects/${id}`);
  await expect(screen.getByRole("button", "Turn on notifications")).toBeVisible();
  await agent.act("Click the Turn on notifications button");
  await expect(notificationsOn(screen)).toBeVisible();
  await feedReady(screen, id);
  await seedWaitingRequest(screen, row(id, "r3"));
  await expect.poll(async () => (await notes(screen)).map((n) => n.tag)).toEqual(["request:r3:1"]);
});

const feedRequests = (names: string[]) => names.filter((name) => name === "newlyWaiting");

test("Feed requests are observable with granted permission", async ({ context, screen }) => {
  await stubNotification(context, "granted");
  const tracker = await trackRemote(context);
  const id = await seedProject(screen);
  await openSettled(screen, `/projects/${id}`);
  await expect.poll(() => feedRequests(remoteNames(tracker)).length).toBeGreaterThan(0);
});

for (const permission of ["denied", "default"] as const) {
  test(`No permission, no feed (${permission})`, async ({ context, screen }) => {
    await stubNotification(context, permission);
    const tracker = await trackRemote(context);
    const id = await seedProject(screen);
    await seedWaitingRequest(screen, row(id, "r4"));
    await openSettled(screen, `/projects/${id}`);
    await expect(
      permission === "denied"
        ? screen.getByText("Notifications blocked by the browser")
        : screen.getByRole("button", "Turn on notifications"),
    ).toBeVisible();
    await expect(screen.getByText("1 waiting for you")).toBeVisible();
    await expect(screen).toHaveTitle(/^\(1\) /);
    expect(feedRequests(remoteNames(tracker))).toEqual([]);
    expect(await notes(screen)).toEqual([]);
  });
}

test("No notification support", async ({ context, screen }) => {
  await stubNotification(context, "unsupported");
  const id = await seedProject(screen);
  await openSettled(screen, `/projects/${id}`);
  await expect(screen.getByRole("heading", { level: 1 })).toBeVisible();
  for (const text of [
    "Turn on notifications",
    "Notifications on",
    "Notifications blocked by the browser",
  ]) {
    await expect(screen.getByText(text, { exact: false })).toHaveCount(0);
  }
});

test("No prefix at zero", async ({ context, screen }) => {
  await stubNotification(context, "granted");
  const id = await seedProject(screen);
  await setAttention(screen, id, 1);
  await openSettled(screen, `/projects/${id}`);
  await expect(screen).toHaveTitle(/^\(1\) /);
  await setAttention(screen, id, 0);
  await expect(screen).not.toHaveTitle(/^\(/);
});

test("Unknown project feed", async ({ screen }) => {
  await screen.navigate("/");
  expect(await newlyWaitingStatus(screen, "bad id")).toBe(404);
});

test("Leaving the project screen hands back at once", async ({ agent, context, screen }) => {
  await stubNotification(context, "granted");
  const id = await seedProject(screen);
  await openSettled(screen, "/");
  await agent.act("Click the {project} project link", { params: { project: "acme/demo" } });
  await expect(notificationsOn(screen)).toBeVisible();
  await feedReady(screen, id);
  await screen.evaluate(() => Reflect.set(window, "stillHere", true));
  await agent.act("Go back in the browser history");
  await expect(screen).toHaveURL(/\/$/);
  // A full page load would close the feed by itself and prove nothing about the hand-back.
  expect(await screen.evaluate(() => Reflect.get(window, "stillHere"))).toBe(true);
  await expect.poll(() => feedActive(screen, id), { timeout: 3000 }).toBe(false);
});
