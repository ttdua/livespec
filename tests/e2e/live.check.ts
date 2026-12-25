import { beforeEach, test, type WebContext, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import {
  bumpFixture,
  bumpFixturePanel,
  editFixture,
  liveSubscribers,
  removeFixture,
  saveDraft,
} from "./support/dialogs-seed.ts";
import { holdRoute } from "./support/hold-route.ts";
import { openLoaded } from "./support/loaded-screen.ts";
import { setAttention } from "./support/notifications-seed.ts";
import { seedProject } from "./support/projects-seed.ts";
import { quietFor } from "./support/quiet-window.ts";
import { whenShortcutScope } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openPage } from "../../e2e/pending.ts";
import {
  keepResourceTimings,
  openRequests,
  remoteName,
  remoteNames,
  trackRemote,
} from "./support/tracking.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const dialogs = (screen: WebScreen) => screen.getByRole("dialog");
const top = (screen: WebScreen) => dialogs(screen).last();
const banner = (screen: WebScreen) => top(screen).getByText("Content changed", { exact: false });
const heading = (screen: WebScreen, title: string) =>
  screen.locator("h2", { within: top(screen) }).filter({ hasText: title });

/** Waits for the live subscriber count to stop changing, so earlier pages have released theirs. */
async function settledSubscribers(screen: WebScreen): Promise<number> {
  let count = await liveSubscribers(screen);
  await expect
    .poll(
      async () => {
        const now = await liveSubscribers(screen);
        const settled = now === count;
        count = now;
        return settled;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return count;
}

test("badge updates live", async ({ screen }) => {
  const id = await seedProject(screen);
  await setAttention(screen, id, 1);
  await screen.navigate(`/projects/${id}`);
  await expect(screen.getByText("1 waiting for you", { exact: false })).toBeVisible();
  await setAttention(screen, id, 2);
  await expect(screen.getByText("2 waiting for you", { exact: false })).toBeVisible();
});

test("update arrives without polling", async ({ context, screen }) => {
  await openLoaded(context, screen, "/?d=fixture:lv1", ["connectionsVersion", "watchItems"]);
  await expect(heading(screen, "Fixture lv1")).toBeVisible();
  await expect.poll(() => liveSubscribers(screen)).toBeGreaterThanOrEqual(1);
  await bumpFixture(screen, "lv1");
  const tracker = await trackRemote(context);
  await expect(banner(screen)).toBeVisible();
  // After the bump command returned, the update came over the open stream: no remote request.
  expect(tracker.requests().map((r) => r.url)).toEqual([]);
  // The tracker does see remote requests, so the empty list above means something.
  await liveSubscribers(screen);
  await expect.poll(() => tracker.count).toBeGreaterThan(0);
});

test("mutation reconnects live queries", async ({ screen }) => {
  await screen.navigate("/?d=fixture:lv2");
  await expect(heading(screen, "Fixture lv2")).toBeVisible();
  await editFixture(screen, "lv2");
  await expect(banner(screen)).toBeVisible();
});

test("stream released after the page closes", async ({ context, screen }) => {
  await screen.navigate("/");
  // Let streams of earlier tests' pages finish releasing before taking the baseline.
  const baseline = await settledSubscribers(screen);
  const other = await context.newScreen();
  await other.navigate("/?d=fixture:lv3");
  await expect(heading(other, "Fixture lv3")).toBeVisible();
  await expect.poll(() => liveSubscribers(screen)).toBeGreaterThan(baseline);
  await other.close();
  await expect.poll(() => liveSubscribers(screen), { timeout: 5000 }).toBeLessThanOrEqual(baseline);
});

test("banner on change", async ({ screen }) => {
  await screen.navigate("/?d=fixture:lv4");
  await expect(heading(screen, "Fixture lv4")).toBeVisible();
  await expect(top(screen).getByRole("button", "Submit")).toBeEnabled();
  await bumpFixture(screen, "lv4");
  await expect(banner(screen)).toBeVisible();
  await expect(top(screen).getByRole("button", "Reload")).toBeVisible();
  await expect(top(screen).getByRole("button", "Submit")).toBeDisabled();
});

test("panel-only change raises no banner", async ({ screen }) => {
  await screen.navigate("/?d=fixture:pv1");
  const latest = top(screen).getByTestId("latest");
  await expect(latest).toHaveText("0");
  await bumpFixturePanel(screen, "pv1");
  await expect(latest).toHaveText("0#1");
  await expect(banner(screen)).toHaveCount(0);
  await expect(top(screen).getByRole("button", "Submit")).toBeEnabled();
});

test("own command raises no banner", async ({ agent, context, screen }) => {
  await openPage(screen, "/?d=fixture:oc1");
  const latest = top(screen).getByTestId("latest");
  await expect(latest).toHaveText("0");
  const held = await holdRoute(context, "touchFixture");
  await agent.act("Click the Touch button in the dialog once");
  await held.reached;
  await expect(latest).toHaveText("1");
  await expect(banner(screen)).toHaveCount(0);
  held.release();
  await expect(top(screen).getByTestId("version")).toHaveText("1");
  await expect(top(screen).getByText("commands done: 1")).toBeVisible();
  await expect(banner(screen)).toHaveCount(0);
});

test("other change during an own command", async ({ agent, context, screen }) => {
  await openPage(screen, "/?d=fixture:oc2");
  const latest = top(screen).getByTestId("latest");
  await expect(latest).toHaveText("0");
  const held = await holdRoute(context, "touchFixture");
  await agent.act("Click the Touch button in the dialog once");
  await held.reached;
  await expect(latest).toHaveText("1");
  // The command's reconnect ended the open stream: the client learns of this change after release.
  await bumpFixture(screen, "oc2");
  held.release();
  await expect(top(screen).getByTestId("version")).toHaveText("1");
  await expect(latest).toHaveText("2");
  await expect(banner(screen)).toBeVisible();
});

test("shown banner stays during an own command", async ({ agent, context, screen }) => {
  await openPage(screen, "/?d=fixture:oc3");
  await expect(top(screen).getByTestId("latest")).toHaveText("0");
  await bumpFixture(screen, "oc3");
  await expect(banner(screen)).toBeVisible();
  const held = await holdRoute(context, "pingFixture");
  await agent.act("Click the Ping button in the dialog once");
  await held.reached;
  await expect(top(screen).getByText("commands started: 1")).toBeVisible();
  await expect(banner(screen)).toBeVisible();
  await bumpFixture(screen, "oc3");
  await expect(top(screen).getByTestId("latest")).toHaveText("2");
  await expect(banner(screen)).toBeVisible();
  held.release();
  await expect(top(screen).getByText("commands done: 1")).toBeVisible();
  await expect(banner(screen)).toBeVisible();
});

test("item removed while open", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:lv5");
  await expect(heading(screen, "Fixture lv5")).toBeVisible();
  await removeFixture(screen, "lv5");
  await expect(banner(screen)).toBeVisible();
  await agent.act("Click the Reload button in the dialog");
  await expect(top(screen).getByText("Not found", { exact: false })).toBeVisible();
  await expect(top(screen)).toContainText("lv5");
});

test("reload clears the banner", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:lv6");
  const version = top(screen).getByTestId("version");
  await expect(version).toHaveText("0");
  await bumpFixture(screen, "lv6");
  await expect(banner(screen)).toBeVisible();
  await agent.act("Click the Reload button in the dialog");
  await expect(banner(screen)).toHaveCount(0);
  await expect(version).toHaveText("1");
  await expect(top(screen).getByRole("button", "Submit")).toBeEnabled();
});

test("top dialog scope only", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:lv7&d=fixture:lv8");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(heading(screen, "Fixture lv8")).toBeVisible();
  await whenShortcutScope(screen, "fixture:lv8");
  await agent.act("Press the r key once, without typing into any field");
  await expect(top(screen).getByText("r pressed: 1")).toBeVisible();
  await expect(dialogs(screen).first().getByText("r pressed: 0")).toBeAttached();
});

/** Counts the `r` keydown events of every document the context loads from now on. */
async function countRKeys(context: WebContext): Promise<void> {
  await context.addInitScript(() => {
    let presses = 0;
    addEventListener(
      "keydown",
      (event) => {
        if (Reflect.get(event, "key") === "r") Reflect.set(window, "__rPresses", ++presses);
      },
      true,
    );
  });
}

test("typing does not trigger shortcuts", async ({ agent, context, screen }) => {
  await countRKeys(context);
  await openPage(screen, "/?d=fixture:lv9");
  const notes = top(screen).getByLabel("Notes");
  await expect(notes).toBeVisible();
  await agent.act(
    "Click the Notes field, then press the r key twice in it as two separate key presses; do not fill or replace its text",
  );
  await expect(notes).toHaveValue("rr");
  expect(await screen.evaluate(() => Reflect.get(window, "__rPresses"))).toBe(2);
  await expect(top(screen).getByText("r pressed: 0")).toBeVisible();
});

test("eight stacked dialogs keep the app responsive", async ({ context, screen }) => {
  await keepResourceTimings(context);
  const tracker = await trackRemote(context);
  // Live streams are the remote requests whose response has not finished. The first-run steps on
  // `/` hold their own connections stream; only the dialog streams count.
  const open = async () =>
    (await openRequests(screen, tracker)).filter((url) => remoteName(url) !== "connectionsVersion")
      .length;
  const ids = Array.from({ length: 8 }, (_, n) => `st${n}`);
  await screen.navigate(`/?${ids.map((id) => `d=fixture:${id}`).join("&")}`);
  await expect(dialogs(screen)).toHaveCount(8);
  await expect(heading(screen, "Fixture st7")).toBeVisible();
  await expect.poll(() => liveSubscribers(screen)).toBeGreaterThanOrEqual(8);
  // One stream for the whole stack (the root page has no badge stream).
  await expect.poll(open).toBeLessThanOrEqual(1);
  expect(await open()).toBeGreaterThanOrEqual(1);
  await saveDraft(screen, "fixture:st7", { notes: "still responsive" });
  await bumpFixture(screen, "st7");
  await expect(banner(screen)).toBeVisible();
  await bumpFixture(screen, "st0");
  await expect(dialogs(screen).first().getByText("Content changed")).toBeAttached();
});

test("dialog deeper than 32 shows content changed", async ({ agent, screen }) => {
  const ids = Array.from({ length: 34 }, (_, n) => `dp${n}`);
  await openPage(screen, `/?${ids.map((id) => `d=fixture:${id}`).join("&")}`);
  await expect(dialogs(screen)).toHaveCount(34);
  const bottom = dialogs(screen).first();
  await expect(bottom.getByTestId("version")).toHaveText("0");
  await expect.poll(() => liveSubscribers(screen)).toBeGreaterThanOrEqual(34);
  await bumpFixture(screen, "dp0");
  // The stream that watches the bottom dialog flags it while it is still covered.
  await expect(bottom.getByText("Content changed")).toBeAttached();
  await expect(top(screen).getByRole("link", "Fixture dp0")).toBeVisible();
  await agent.act("Click the first crumb Fixture dp0 in the breadcrumb");
  await expect(dialogs(screen)).toHaveCount(1);
  await expect(banner(screen)).toBeVisible();
});

test("superseded stack streams are released", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:ss1&d=fixture:ss2&d=fixture:ss3");
  await expect(dialogs(screen)).toHaveCount(3);
  await expect(heading(screen, "Fixture ss3")).toBeVisible();
  await expect(screen.locator("html[data-shortcuts-scope]")).toHaveCount(1);
  await expect.poll(() => liveSubscribers(screen)).toBe(3);
  // Closing the top dialog opens a stream for the two left; the one for three must be released.
  await agent.act("Press the Escape key");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect.poll(() => liveSubscribers(screen)).toBe(2);
  // No reconnect loop after a supersede: the count stays put over a settle window.
  await quietFor(2000, "no reconnect loop after a superseded stream");
  expect(await liveSubscribers(screen)).toBe(2);
  // Closing every dialog releases the last stream too.
  await agent.act("Press the Escape key");
  await expect(screen).toHaveURL(/d=fixture%3Ass1$/);
  await agent.act("Press the Escape key");
  await expect(screen).not.toHaveURL(/d=/);
  await expect(screen.locator("html[data-shortcuts-scope]")).toHaveCount(0);
  await expect.poll(() => liveSubscribers(screen)).toBe(0);
  await quietFor(2000, "no stream reopens after the last dialog closes");
  expect(await liveSubscribers(screen)).toBe(0);
});

/** Waits until `settle` ms pass without a new request and returns the count. */
async function watchRequests(count: () => number, settle = 1500): Promise<number> {
  let last = -1;
  while (count() !== last) {
    last = count();
    await quietFor(settle, "no new watchItems request while the streams settle");
  }
  return count();
}

test("superseded streams are not reconnected in a loop", async ({ agent, context, screen }) => {
  const tracker = await trackRemote(context);
  const count = () => remoteNames(tracker).filter((name) => name === "watchItems").length;
  await openPage(screen, "/?d=fixture:rs1");
  await expect(top(screen).getByRole("button", /Spec rs1/)).toBeVisible();
  await agent.act("Click the related item Spec rs1 in the open dialog");
  await expect(dialogs(screen)).toHaveCount(2);
  const afterChange = await watchRequests(count);
  expect(afterChange).toBeGreaterThan(0);
  // A further settle window brings no new request: the ended streams stay ended.
  await quietFor(3000, "ended streams stay ended after a change");
  expect(count()).toBe(afterChange);
  await agent.act("Press the Escape key twice, as two separate key presses");
  await expect(dialogs(screen)).toHaveCount(0);
  const afterClose = await watchRequests(count);
  expect(afterClose - afterChange).toBeLessThanOrEqual(2);
  await quietFor(3000, "ended streams stay ended after the dialogs close");
  expect(count()).toBe(afterClose);
});

test("server rendering a deep link claims no stream", async ({ request, screen }) => {
  await screen.navigate("/");
  const baseline = await settledSubscribers(screen);
  const response = await request.get("/?d=fixture:ssr1&d=fixture:ssr2");
  expect(response.ok).toBe(true);
  await quietFor(1000, "a server-rendered deep link claims no stream");
  expect(await liveSubscribers(screen)).toBe(baseline);
});
