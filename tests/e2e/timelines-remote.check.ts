import { beforeEach, test, type WebContext, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { openPage } from "../../e2e/pending.ts";
import { inputLog, logInput } from "./support/input-log.ts";
import { seedProject } from "./support/projects-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import {
  actionButton,
  activityRows,
  delayUntil,
  dialogGroup,
  failNext,
  openDialog,
  openLoadedDialog,
  timelineList,
  timelineStatus,
  topDialog,
} from "./support/timelines-dialog.ts";
import {
  driveChange,
  driveSession,
  idOf,
  seedTimeline,
  timelineReads,
} from "./support/timelines-seed.ts";
import { remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

/** Resolves once the page sends no further request, of any kind. */
async function quiet(context: WebContext): Promise<void> {
  const settling = await context.trackRequests(undefined, { captureBodies: false });
  await untilQuiet(() => settling.count);
  await settling.stop();
}

test("Action updates in the same request", async ({ agent, context, screen }) => {
  await openLoadedDialog(screen, "change", idOf(await seedTimeline(screen, "idle"), "per-ip-cap"));
  await expect(actionButton(screen, "Pause")).toBeVisible();
  await quiet(context);
  const tracker = await trackRemote(context);
  await agent.act("Click Pause");
  await expect(timelineList(screen).getByRole("button", "Paused")).toBeVisible();
  await expect(actionButton(screen, "Resume")).toBeVisible();
  await untilQuiet(() => tracker.count);
  const names = remoteNames(tracker);
  expect(names.filter((name) => name === "runTimelineAction")).toHaveLength(1);
  expect(names).not.toContain("getTimeline");
  expect(names).not.toContain("getItem");
});

test("Old change link opens the dialog", async ({ request, screen }) => {
  const seeded = await seedTimeline(screen, "shaping-approved");
  for (const [kind, title] of [
    ["change", "login-hardening"],
    ["shaping", "Login review"],
  ] as const) {
    const id = idOf(seeded, title);
    const path = `/projects/${seeded.projectId}/${kind}s/${id}`;
    const response = await request.get(path, { redirect: "manual" });
    expect(response.status).toBe(307);
    expect(decodeURIComponent(response.headers.get("location") ?? "")).toContain(`d=${kind}:${id}`);
    await openPage(screen, path);
    await expect(screen.getByRole("dialog", title)).toBeVisible();
  }
});

test("Item of another project", async ({ request, screen }) => {
  const seeded = await seedTimeline(screen, "shaping-approved");
  const other = await seedProject(screen, "other");
  expect(other).not.toBe(seeded.projectId);
  for (const path of [
    `changes/${idOf(seeded, "login-hardening")}`,
    `shapings/${idOf(seeded, "Login review")}`,
    "changes/change_nope",
  ]) {
    const response = await request.get(`/projects/${other}/${path}`, { redirect: "manual" });
    expect(response.status, path).toBe(404);
  }
});

test("Older activity loads on request: a failed page is read again", async ({
  agent,
  context,
  screen,
}) => {
  await openLoadedDialog(screen, "session", idOf(await seedTimeline(screen, "activity"), "main"));
  const rows = activityRows(screen);
  const failed = topDialog(screen).getByText("Older activity could not be loaded");
  await expect(rows).toHaveCount(50);
  await quiet(context);
  await failNext(context, "getActivity");
  await agent.act("Click Load older once. It is expected to fail with a message");
  await expect(failed).toBeVisible();
  await expect(rows).toHaveCount(50);
  await agent.act("Click Load older again, once");
  await expect(rows).toHaveCount(100);
  await expect(failed).toHaveCount(0);
});

test("Malformed argument", async ({ screen }) => {
  const main = idOf(await seedTimeline(screen, "idle"), "main");
  const before = await timelineReads(screen);
  expect(await timelineStatus(screen, "getActivity", { sessionId: main, limit: 1000 })).toBe(400);
  expect(await timelineStatus(screen, "getActivity", { sessionId: "not a session id" })).toBe(400);
  expect(await timelineReads(screen)).toBe(before);
  // A valid call does read, so the equality above means something.
  expect(await timelineStatus(screen, "getActivity", { sessionId: main })).toBe(0);
  expect(await timelineReads(screen)).toBeGreaterThan(before);
});

test("Unknown item", async ({ screen }) => {
  await seedTimeline(screen, "idle");
  const unknown = { kind: "change", id: "change_nope", action: "pause" };
  expect(await timelineStatus(screen, "runTimelineAction", unknown)).toBe(404);
});

test("Change closed meanwhile", async ({ agent, context, screen }) => {
  const changeId = idOf(await seedTimeline(screen, "idle"), "per-ip-cap");
  await openLoadedDialog(screen, "change", changeId);
  await quiet(context);
  // The click reaches the server only after the merge, while the dialog still offers `Pause`.
  let mergedMeanwhile = false;
  await delayUntil(context, "runTimelineAction", async () => {
    await driveChange(screen, changeId, "merge");
    await expect(actionButton(screen, "Pause")).toBeVisible();
    mergedMeanwhile = true;
  });
  await agent.act("Click Pause once");
  await expect(topDialog(screen).getByRole("alert")).toHaveText("the change is closed");
  expect(mergedMeanwhile).toBe(true);
  await expect(dialogGroup(screen, "Actions")).toHaveCount(0);
});

test("Refused actions: a second click sends nothing", async ({ agent, context, screen }) => {
  const changeId = idOf(await seedTimeline(screen, "idle"), "per-ip-cap");
  await logInput(context);
  await openLoadedDialog(screen, "change", changeId);
  await quiet(context);
  const bothClicks = ["click on Pause", "click on Pause"];
  // The first click's request is held until the second click has happened.
  await delayUntil(context, "runTimelineAction", () =>
    expect.poll(() => inputLog(screen)).toEqual(bothClicks),
  );
  const tracker = await trackRemote(context);
  await agent.act("Double-click the Pause button once");
  await expect(actionButton(screen, "Resume")).toBeVisible();
  await untilQuiet(() => tracker.count);
  expect(await inputLog(screen)).toEqual(bothClicks);
  expect(remoteNames(tracker).filter((name) => name === "runTimelineAction")).toHaveLength(1);
  await expect(topDialog(screen).getByRole("alert")).toHaveCount(0);
});

const sessionState = (screen: WebScreen) =>
  screen.locator("dl > div", { within: topDialog(screen) }).filter({ hasText: "State" });

test("Interrupt without a running turn", async ({ screen }) => {
  const changeId = idOf(await seedTimeline(screen, "idle"), "per-ip-cap");
  const interrupt = { kind: "change", id: changeId, action: "interrupt" };
  expect(await timelineStatus(screen, "runTimelineAction", interrupt)).toBe(409);
  await openDialog(screen, "change", changeId);
  await expect(timelineList(screen).getByRole("button", /^Define/)).toBeVisible();
  await expect(timelineList(screen).getByRole("button", "Interrupted")).toHaveCount(0);
});

test("Shaping with a live session", async ({ screen }) => {
  const seeded = await seedTimeline(screen, "shaping");
  const session = idOf(seeded, "session");
  const shapingId = idOf(seeded, "Rate limits");
  await driveSession(screen, session, [{ kind: "finish-turn" }]);
  await openDialog(screen, "session", session);
  await expect(sessionState(screen)).toContainText("idle");
  const open = { kind: "shaping", id: shapingId, action: "new-session" };
  expect(await timelineStatus(screen, "runTimelineAction", open)).toBe(409);
  await openDialog(screen, "shaping", shapingId);
  await expect(dialogGroup(screen, "Sessions").getByRole("button", /^session /)).toHaveCount(1);
});

test("Main session cannot be stopped", async ({ screen }) => {
  const main = idOf(await seedTimeline(screen, "idle"), "main");
  await openDialog(screen, "session", main);
  await expect(sessionState(screen)).toContainText("idle");
  expect(await timelineStatus(screen, "stopSession", { sessionId: main })).toBe(409);
  await openDialog(screen, "session", main);
  await expect(sessionState(screen)).toContainText("idle");
});
