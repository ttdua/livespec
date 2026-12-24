import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { COVER_LIMIT_MS } from "../../apps/web/src/lib/shared/domain/mutation-cover.ts";
import { quietFor } from "./support/quiet-window.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import {
  actionButton,
  activityRows,
  dialogGroup,
  gateRequests,
  openDialog,
  openLoadedDialog,
  statusLine,
  timelineList,
  topDialog,
} from "./support/timelines-dialog.ts";
import {
  driveChange,
  driveSession,
  driveShaping,
  idOf,
  seedTimeline,
} from "./support/timelines-seed.ts";
import {
  keepResourceTimings,
  openRequests,
  remoteName,
  remoteNames,
  trackRemote,
  untilQuiet,
} from "./support/tracking.ts";

/** Long enough for a new version to reach the page and cause a read when nothing holds it back. */
const HOLD_WINDOW_MS = 2000;
/** `pauseAt` needs a time the page has not reached yet. */
const PAUSE_AHEAD_MS = 60_000;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const banner = (screen: WebScreen) => screen.getByText("Content changed", { exact: false });
const row = (screen: WebScreen, name: string) =>
  timelineList(screen).getByRole("button", { name, exact: true });
const activity = (screen: WebScreen) => topDialog(screen).getByRole("region", "Activity");

test("New step appears live", async ({ screen }) => {
  const changeId = idOf(await seedTimeline(screen, "loop"), "per-ip-cap");
  await openDialog(screen, "change", changeId);
  await expect(row(screen, "Plan (2)")).toBeVisible();
  await expect(row(screen, "Build (2)")).toHaveCount(0);
  await driveChange(screen, changeId, "next-phase");
  await expect(row(screen, "Build (2)")).toBeVisible();
  await expect(banner(screen)).toHaveCount(0);
});

test("Session state follows live", async ({ screen }) => {
  const seeded = await seedTimeline(screen, "idle");
  await openDialog(screen, "change", idOf(seeded, "per-ip-cap"));
  const session = dialogGroup(screen, "Sessions").getByRole("button", /main/);
  await expect(session).toContainText("idle");
  await expect(actionButton(screen, "Pause")).toBeVisible();
  await expect(actionButton(screen, "Interrupt")).toHaveCount(0);
  await driveSession(screen, idOf(seeded, "main"), [{ kind: "start-turn" }]);
  await expect(session).toContainText("running");
  await expect(actionButton(screen, "Interrupt")).toBeVisible();
  await expect(banner(screen)).toHaveCount(0);
});

test("Dependency merged while the dialog is open", async ({ screen }) => {
  const seeded = await seedTimeline(screen, "running");
  await openDialog(screen, "change", idOf(seeded, "audit-log"));
  const dependency = dialogGroup(screen, "Dependencies").getByRole("button", /per-ip-cap/);
  await expect(statusLine(screen)).toContainText("blocked");
  await expect(dependency).toBeVisible();
  await expect(dependency).not.toContainText("done");
  await driveChange(screen, idOf(seeded, "per-ip-cap"), "merge");
  // The derived status of a merged change is `done`.
  await expect(dependency).toContainText("done");
  await expect(statusLine(screen)).not.toContainText("blocked");
  await expect(banner(screen)).toHaveCount(0);
});

test("Shaping progress appears live", async ({ screen }) => {
  const shapingId = idOf(await seedTimeline(screen, "shaping"), "Rate limits");
  await openDialog(screen, "shaping", shapingId);
  await expect(timelineList(screen).getByRole("listitem").first()).toBeVisible();
  await expect(timelineList(screen)).not.toContainText("surveyed the rate limiter");
  await driveShaping(screen, shapingId, "surveyed the rate limiter");
  await expect(timelineList(screen)).toContainText("surveyed the rate limiter");
  await expect(banner(screen)).toHaveCount(0);
});

test("Activity arrives live", async ({ screen }) => {
  const main = idOf(await seedTimeline(screen, "idle"), "main");
  await openDialog(screen, "session", main);
  await expect(activity(screen)).toContainText("None");
  await driveSession(screen, main, [
    { kind: "start-turn" },
    { kind: "message", text: "Reading the limiter" },
    { kind: "tool-call", name: "read_limiter", status: "completed" },
  ]);
  const rows = activityRows(screen);
  await expect(rows.filter({ hasText: "Reading the limiter" })).toHaveCount(1);
  await expect(rows.last()).toContainText("read_limiter");
  await expect(banner(screen)).toHaveCount(0);
});

test("Activity arrives live: only its newest page is read again", async ({ context, screen }) => {
  const main = idOf(await seedTimeline(screen, "idle"), "main");
  await driveSession(screen, main, [{ kind: "start-turn" }]);
  const opening = await trackRemote(context);
  await openDialog(screen, "session", main);
  await expect(activity(screen)).toContainText("None");
  await untilQuiet(() => opening.count);
  await opening.stop();
  const tracker = await trackRemote(context);
  await driveSession(screen, main, [{ kind: "message", text: "Reading the limiter" }]);
  await expect(activity(screen)).toContainText("Reading the limiter");
  await untilQuiet(() => tracker.count);
  const reads = remoteNames(tracker).filter((name) => name.startsWith("get"));
  expect([...new Set(reads)]).toEqual(["getActivity"]);
});

test("Timelines update live: a command that hangs holds the reloads back only for a while", async ({
  agent,
  context,
  screen,
}) => {
  const scout = idOf(await seedTimeline(screen, "running"), "scout");
  await context.clock.install();
  await openLoadedDialog(screen, "session", scout);
  await expect(activity(screen)).toContainText("None");
  const gate = await gateRequests(context, "stopSession");
  const confirm = topDialog(screen).getByRole("button", "Confirm");
  await agent.act("Click Stop in the session dialog. It is expected to ask for a confirmation");
  await expect(confirm).toBeVisible();
  // From here only `runFor` moves the page's time, so a slow machine cannot use up the hold.
  await context.clock.pauseAt(Date.now() + PAUSE_AHEAD_MS);
  await agent.act("Click Confirm once");
  await expect(confirm).toHaveCount(0);
  await expect(actionButton(screen, "Stop")).toHaveAttribute("aria-disabled", "true");
  await gate.reached;
  const tracker = await trackRemote(context);
  const reads = () => remoteNames(tracker).filter((name) => name.startsWith("get"));
  await driveSession(screen, scout, [{ kind: "message", text: "Still surveying" }]);
  await quietFor(HOLD_WINDOW_MS, "the running command holds the reload back");
  expect(reads()).toEqual([]);
  await expect(activity(screen)).not.toContainText("Still surveying");
  await context.clock.runFor(COVER_LIMIT_MS);
  await expect(activity(screen)).toContainText("Still surveying");
  expect(reads()).toContain("getActivity");
  await context.clock.resume();
  gate.release();
  await expect(topDialog(screen).getByText("closed", { exact: true })).toBeVisible();
});

test("No stream per dialog", async ({ agent, context, screen }) => {
  const changeId = idOf(await seedTimeline(screen, "running"), "per-ip-cap");
  await keepResourceTimings(context);
  const tracker = await trackRemote(context);
  const streams = async () =>
    (await openRequests(screen, tracker)).filter(
      (url) => remoteName(url)?.startsWith("watch") === true,
    ).length;
  await openLoadedDialog(screen, "change", changeId);
  const withOne = await untilQuiet(streams);
  expect(withOne).toBeGreaterThan(0);
  await agent.act("Click the Shaping Rate limits in the Origin group");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await expect(dialogGroup(screen, "Sessions").getByRole("button", /^session /)).toBeVisible();
  await agent.act("Click the shaping session in the Sessions group of the top dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(3);
  await expect(activity(screen)).toBeVisible();
  expect(await untilQuiet(streams)).toBe(withOne);
});
