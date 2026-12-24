import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Locator } from "e2e";
import { inputLog, logInput } from "./support/input-log.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import {
  actionButton,
  activityRows,
  dialogGroup,
  dialogList,
  dialogTitle,
  failAll,
  failNext,
  gateRequests,
  openDialog,
  openLoadedDialog,
  timelineList,
  topDialog,
} from "./support/timelines-dialog.ts";
import {
  driveSession,
  driveShaping,
  idOf,
  seedTimeline,
  type SessionStep,
} from "./support/timelines-seed.ts";
import { remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const activity = (screen: WebScreen) => dialogList(screen, "Activity");
const olderButton = (screen: WebScreen) => topDialog(screen).getByRole("button", "Load older");
const heading = (screen: WebScreen, name: string) =>
  topDialog(screen).getByRole("heading", { name, exact: true });

/** Seeds a session with 120 activity rows and opens its dialog on the newest 50; returns its id. */
async function openActivity(screen: WebScreen): Promise<string> {
  const main = idOf(await seedTimeline(screen, "activity"), "main");
  await openLoadedDialog(screen, "session", main);
  await expect(activityRows(screen)).toHaveCount(50);
  await expect.poll(() => fromEnd(screen)).toBeLessThanOrEqual(1);
  return main;
}

/** How far the activity list of the only dialog is scrolled away from its end, in px. */
const fromEnd = (screen: WebScreen): Promise<number> =>
  screen.evaluate(() => {
    const list = document.querySelector("[role=dialog] section ol")?.parentElement?.parentElement;
    if (list === null || list === undefined) throw new Error("no activity list");
    return Math.round(list.scrollHeight - list.clientHeight - list.scrollTop);
  });

/** Scrolls the activity list as the reader does; resolves once the app has handled the scroll. */
async function scrollActivityTo(screen: WebScreen, offset: number): Promise<void> {
  await screen.evaluate(
    (top: number) =>
      new Promise<null>((done) => {
        const list = document.querySelector("[role=dialog] section ol")?.parentElement
          ?.parentElement;
        if (list === null || list === undefined) throw new Error("no activity list");
        list.addEventListener("scroll", () => done(null), { once: true });
        list.scrollTop = top;
      }),
    offset,
  );
}

/** Resolves after a whole frame: the resize observers of what is shown now have run. */
const frameDone = (screen: WebScreen): Promise<null> =>
  screen.evaluate(
    () =>
      new Promise<null>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done(null)));
      }),
  );

/** Where the row starts in the viewport, in whole px. */
async function topOf(row: Locator): Promise<number> {
  const box = await row.boundingBox();
  if (box === null) throw new Error("the row is not rendered");
  return Math.round(box.y);
}

test("Markup in agent output", async ({ agent, context, screen }) => {
  const markup = "<img src=x onerror=alert(1)>";
  const alerts: string[] = [];
  await context.onDialog(async (dialog) => {
    alerts.push(dialog.message);
    await dialog.dismiss();
  });
  const main = idOf(await seedTimeline(screen, "idle"), "main");
  await openLoadedDialog(screen, "session", main);
  await driveSession(screen, main, [
    { kind: "start-turn" },
    { kind: "message", text: markup },
    { kind: "tool-call", name: "bash", status: "completed", output: markup },
  ]);
  await expect(activityRows(screen).filter({ hasText: markup })).toHaveCount(1);
  await expect(activity(screen).getByRole("button", /bash/)).toBeVisible();
  await agent.act("Unfold the completed bash call in the activity");
  await expect(dialogGroup(screen, "Output")).toContainText(markup);
  await expect(screen.locator("img[src=x]")).toHaveCount(0);
  expect(alerts).toEqual([]);
});

test("Session activity: a folded edit shows its path and line counts", async ({ screen }) => {
  await openActivity(screen);
  const edit = activity(screen).getByRole("button", /^edit completed/);
  await expect(edit).toHaveAttribute("aria-expanded", "false");
  await expect(edit).toHaveText(/src\/net\/client-ip\.ts \+1 -1$/);
  await expect(dialogGroup(screen, "src/net/client-ip.ts")).toHaveCount(0);
});

test("Session dialog: an interrupted session waits for your message", async ({ agent, screen }) => {
  const seeded = await seedTimeline(screen, "running");
  const waits = topDialog(screen).getByText("Waits for your message", { exact: true });
  await openLoadedDialog(screen, "session", idOf(seeded, "main"));
  await expect(waits).toHaveCount(0);
  await openLoadedDialog(screen, "change", idOf(seeded, "per-ip-cap"));
  await agent.act("Click Interrupt");
  await expect(actionButton(screen, "Interrupt")).toHaveCount(0);
  await openLoadedDialog(screen, "session", idOf(seeded, "main"));
  await expect(waits).toBeVisible();
});

test("Session Inputs: an Input unfolds to its full text", async ({ agent, screen }) => {
  await openLoadedDialog(screen, "session", idOf(await seedTimeline(screen, "idle"), "main"));
  const context = dialogList(screen, "Inputs").getByRole("listitem").first();
  await expect(context).toContainText("Change context");
  await expect(context).not.toContainText("Fixture change per-ip-cap");
  await agent.act("Unfold the Input Change context");
  await expect(context.getByRole("button")).toHaveAttribute("aria-expanded", "true");
  await expect(context).toContainText("Fixture change per-ip-cap");
});

test("Older activity loads on request: the reader keeps their place", async ({ agent, screen }) => {
  await openActivity(screen);
  await scrollActivityTo(screen, 0);
  await expect(olderButton(screen)).toBeInViewport();
  // The first of the newest 50 rows; 50 older ones come before it.
  const first = activityRows(screen).filter({ hasText: "Step 36" });
  const before = await topOf(first);
  await agent.act("Click Load older");
  await expect(activityRows(screen)).toHaveCount(100);
  await expect.poll(async () => Math.abs((await topOf(first)) - before)).toBeLessThanOrEqual(1);
});

const arrival = (text: string): SessionStep => ({ kind: "message", text: `${text}\n`.repeat(8) });

test("Activity arrives live: the list follows at the end", async ({ screen }) => {
  const main = await openActivity(screen);
  await driveSession(screen, main, [{ kind: "start-turn" }, arrival("followed")]);
  await expect(activity(screen)).toContainText("followed");
  await expect.poll(() => fromEnd(screen)).toBeLessThanOrEqual(1);
});

test("Activity arrives live: a reader who scrolled up stays", async ({ screen }) => {
  const main = await openActivity(screen);
  await scrollActivityTo(screen, 200);
  const seen = activityRows(screen).filter({ hasText: "Step 41" });
  const before = await topOf(seen);
  expect(await fromEnd(screen)).toBeGreaterThan(1);
  await driveSession(screen, main, [{ kind: "start-turn" }, arrival("unseen")]);
  await expect(activity(screen)).toContainText("unseen");
  await frameDone(screen);
  expect(await topOf(seen)).toBe(before);
  expect(await fromEnd(screen)).toBeGreaterThan(1);
});

test("Older activity loads on request: focus stays when the button goes", async ({
  agent,
  context,
  screen,
}) => {
  await logInput(context);
  await openActivity(screen);
  await agent.act(
    "Send one key press, the key Enter, to the Load older button. This is a keyboard test: use the key press action and never tap or click",
  );
  await expect(activityRows(screen)).toHaveCount(100);
  await agent.act(
    "Send one more key press, the key Enter, to the Load older button. This is a keyboard test: use the key press action and never tap or click",
  );
  await expect(olderButton(screen)).toHaveCount(0);
  await expect(heading(screen, "Activity")).toBeFocused();
  expect(await inputLog(screen)).toEqual(["Enter on Load older", "Enter on Load older"]);
});

test("Interrupt stops the turn: focus stays when the button goes", async ({
  agent,
  context,
  screen,
}) => {
  await logInput(context);
  const changeId = idOf(await seedTimeline(screen, "running"), "per-ip-cap");
  await openLoadedDialog(screen, "change", changeId);
  await agent.act(
    "Send one key press, the key Enter, to the Interrupt button. This is a keyboard test: use the key press action and never tap or click",
  );
  await expect(actionButton(screen, "Interrupt")).toHaveCount(0);
  await expect(dialogGroup(screen, "Actions")).toBeFocused();
  expect(await inputLog(screen)).toEqual(["Enter on Interrupt"]);
});

test("Stop closes the subagent: focus stays when the button goes", async ({
  agent,
  context,
  screen,
}) => {
  await logInput(context);
  await openLoadedDialog(screen, "session", idOf(await seedTimeline(screen, "running"), "scout"));
  await agent.act(
    "Send one key press, the key Enter, to the Stop button, which then asks for a confirmation. This is a keyboard test: use the key press action and never tap or click",
  );
  await expect(topDialog(screen).getByRole("button", "Confirm")).toBeFocused();
  await agent.act(
    "Press the Enter key once, sent to whatever has the focus now: choose no element for the key press",
  );
  await expect(topDialog(screen).getByRole("button", "Stop")).toHaveCount(0);
  await expect(dialogTitle(screen)).toBeFocused();
  expect(await inputLog(screen)).toEqual(["Enter on Stop", "Enter on Confirm"]);
});

test("Timelines update live: a failed reload is tried again", async ({ context, screen }) => {
  const shapingId = idOf(await seedTimeline(screen, "shaping"), "Rate limits");
  const opening = await trackRemote(context);
  await openDialog(screen, "shaping", shapingId);
  await expect(timelineList(screen).getByRole("listitem").first()).toBeVisible();
  await untilQuiet(() => opening.count);
  await opening.stop();
  const tracker = await trackRemote(context);
  const reloads = () => remoteNames(tracker).filter((name) => name === "getItem").length;
  await failNext(context, "getItem");
  // One event, so one new version: only the retry can make the second request.
  await driveShaping(screen, shapingId, "surveyed the rate limiter");
  await expect.poll(reloads).toBe(2);
  expect(await untilQuiet(reloads)).toBe(2);
});

test("Timelines update live: a failed first read does not hold the dialog back", async ({
  context,
  screen,
}) => {
  const shapingId = idOf(await seedTimeline(screen, "shaping"), "Rate limits");
  // Every read fails: a single failure is read again at once by the live follower.
  await failAll(context, "getTimeline");
  await openDialog(screen, "shaping", shapingId);
  await expect(topDialog(screen).getByText("Timeline unavailable")).toBeVisible();
  await expect(dialogList(screen, "Thread")).toContainText("The survey covers it");
  await expect(dialogGroup(screen, "Sources")).toContainText("#12");
});

test("Interrupt stops the turn: it works while the timeline is still being read", async ({
  agent,
  context,
  screen,
}) => {
  const changeId = idOf(await seedTimeline(screen, "running"), "per-ip-cap");
  const gate = await gateRequests(context, "getTimeline");
  await openDialog(screen, "change", changeId);
  await gate.reached;
  await expect(actionButton(screen, "Interrupt")).toBeVisible();
  await expect(timelineList(screen)).toHaveCount(0);
  await agent.act("Click Interrupt. The timeline of the dialog may keep loading");
  await expect(actionButton(screen, "Interrupt")).toHaveCount(0);
  await expect(actionButton(screen, "Pause")).toBeVisible();
  gate.release();
  await expect(timelineList(screen).getByRole("listitem").first()).toBeVisible();
});

test("New session for a Shaping: it works while the thread is still being read", async ({
  agent,
  context,
  screen,
}) => {
  const shapingId = idOf(await seedTimeline(screen, "shaping-failed"), "Rate limits");
  const gate = await gateRequests(context, "getThread");
  await openDialog(screen, "shaping", shapingId);
  await gate.reached;
  await expect(actionButton(screen, "New session")).toBeVisible();
  await agent.act("Click New session. The rest of the dialog keeps loading");
  await expect(actionButton(screen, "New session")).toHaveCount(0);
  await expect(topDialog(screen).getByRole("alert")).toHaveCount(0);
  await expect(heading(screen, "Thread")).toHaveCount(0);
  gate.release();
  await expect(heading(screen, "Thread")).toBeVisible();
});

test("Timelines update live: a slow reload hides nothing", async ({ context, screen }) => {
  const shapingId = idOf(await seedTimeline(screen, "shaping"), "Rate limits");
  await openDialog(screen, "shaping", shapingId);
  await expect(timelineList(screen).getByRole("listitem").first()).toBeVisible();
  const gate = await gateRequests(context, "getTimeline");
  await driveShaping(screen, shapingId, "surveyed the rate limiter");
  await gate.reached;
  await frameDone(screen);
  await expect(timelineList(screen)).toBeVisible();
  await expect(dialogGroup(screen, "Sources")).toBeVisible();
  gate.release();
  await expect(timelineList(screen)).toContainText("surveyed the rate limiter");
});

test("Timelines update live: reading a failed first read again hides nothing", async ({
  context,
  screen,
}) => {
  const shapingId = idOf(await seedTimeline(screen, "shaping"), "Rate limits");
  const gate = await gateRequests(context, "getTimeline");
  // Runs before the gate, so only the first read fails and the next one is held.
  await failNext(context, "getTimeline");
  await openDialog(screen, "shaping", shapingId);
  await gate.reached;
  await frameDone(screen);
  await expect(topDialog(screen).getByText("Timeline unavailable")).toBeVisible();
  await expect(dialogGroup(screen, "Sources")).toBeVisible();
  gate.release();
  await expect(timelineList(screen).getByRole("listitem").first()).toBeVisible();
});

test("Session dialog: a failed first read of the Inputs does not hold the activity back", async ({
  context,
  screen,
}) => {
  const main = idOf(await seedTimeline(screen, "activity"), "main");
  await failAll(context, "getSessionInputs");
  await openDialog(screen, "session", main);
  await expect(topDialog(screen).getByText("Inputs unavailable")).toBeVisible();
  await expect(activityRows(screen)).toHaveCount(50);
  await expect.poll(() => fromEnd(screen)).toBeLessThanOrEqual(1);
});
