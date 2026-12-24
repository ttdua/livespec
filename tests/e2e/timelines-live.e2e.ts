import { expect, test, type Page, type Request } from "@playwright/test";
import { COVER_LIMIT_MS } from "../../apps/web/src/lib/shared/domain/mutation-cover.ts";
import { remoteName } from "./support/chat.ts";
import {
  driveChange,
  driveSession,
  driveShaping,
  resetFixture,
  seedTimeline,
} from "./support/fixture.ts";
import { untilQuiet } from "./support/request-count.ts";
import {
  actionButton,
  dialogGroup,
  gateRequests,
  openDialog,
  timelineList,
  topDialog,
} from "./support/timeline.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

const banner = (page: Page) => page.getByText("Content changed");
const row = (page: Page, name: string) =>
  timelineList(page).getByRole("button", { name, exact: true });

test("New step appears live", async ({ page }) => {
  const { ids } = await seedTimeline(page, "loop");
  await openDialog(page, "change", ids["per-ip-cap"]);
  await expect(row(page, "Plan (2)")).toBeVisible();
  await expect(row(page, "Build (2)")).toHaveCount(0);
  await driveChange(page, ids["per-ip-cap"] ?? "", "next-phase");
  await expect(row(page, "Build (2)")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});

test("Session state follows live", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  await openDialog(page, "change", ids["per-ip-cap"]);
  const session = dialogGroup(page, "Sessions").getByRole("button", { name: /main/ });
  await expect(session).toContainText("idle");
  await expect(actionButton(page, "Pause")).toBeVisible();
  await expect(actionButton(page, "Interrupt")).toHaveCount(0);
  await driveSession(page, ids["main"] ?? "", [{ kind: "start-turn" }]);
  await expect(session).toContainText("running");
  await expect(actionButton(page, "Interrupt")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});

test("Dependency merged while the dialog is open", async ({ page }) => {
  const { ids } = await seedTimeline(page, "running");
  await openDialog(page, "change", ids["audit-log"]);
  const status = topDialog(page).locator("h2 + p").last();
  const dependency = dialogGroup(page, "Dependencies").getByRole("button", { name: /per-ip-cap/ });
  await expect(status).toContainText("blocked");
  await expect(dependency).not.toContainText("done");
  await driveChange(page, ids["per-ip-cap"] ?? "", "merge");
  // The derived status of a merged change is `done`.
  await expect(dependency).toContainText("done");
  await expect(status).not.toContainText("blocked");
  await expect(banner(page)).toHaveCount(0);
});

test("Shaping progress appears live", async ({ page }) => {
  const { ids } = await seedTimeline(page, "shaping");
  await openDialog(page, "shaping", ids["Rate limits"]);
  await expect(timelineList(page).getByRole("listitem").first()).toBeVisible();
  await expect(timelineList(page)).not.toContainText("surveyed the rate limiter");
  await driveShaping(page, ids["Rate limits"] ?? "", "surveyed the rate limiter");
  await expect(timelineList(page)).toContainText("surveyed the rate limiter");
  await expect(banner(page)).toHaveCount(0);
});

test("Activity arrives live", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  await openDialog(page, "session", ids["main"]);
  const rows = topDialog(page)
    .getByRole("list", { name: "Activity", exact: true })
    .getByRole("listitem");
  await expect(topDialog(page).getByRole("region", { name: "Activity" })).toContainText("None");
  await driveSession(page, ids["main"] ?? "", [
    { kind: "start-turn" },
    { kind: "message", text: "Reading the limiter" },
    { kind: "tool-call", name: "read_limiter", status: "completed" },
  ]);
  await expect(rows.filter({ hasText: "Reading the limiter" })).toHaveCount(1);
  await expect(rows.last()).toContainText("read_limiter");
  await expect(banner(page)).toHaveCount(0);
});

test("Activity arrives live: only its newest page is read again", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  const main = ids["main"] ?? "";
  await driveSession(page, main, [{ kind: "start-turn" }]);
  const reads: string[] = [];
  page.on("request", (r) => {
    const name = remoteName(r.url());
    if (name?.startsWith("get") === true) reads.push(name);
  });
  await openDialog(page, "session", main);
  await expect(topDialog(page).getByRole("region", { name: "Activity" })).toContainText("None");
  await untilQuiet(() => reads.length);
  reads.length = 0;
  await driveSession(page, main, [{ kind: "message", text: "Reading the limiter" }]);
  await expect(topDialog(page).getByRole("region", { name: "Activity" })).toContainText(
    "Reading the limiter",
  );
  await untilQuiet(() => reads.length);
  expect(new Set(reads)).toEqual(new Set(["getActivity"]));
});

test("Timelines update live: a command that hangs holds the reloads back only for a while", async ({
  page,
}) => {
  const { ids } = await seedTimeline(page, "running");
  await page.clock.install();
  await openDialog(page, "session", ids["scout"]);
  const activity = topDialog(page).getByRole("region", { name: "Activity" });
  await expect(activity).toContainText("None");
  const gate = await gateRequests(page, "stopSession");
  await actionButton(page, "Stop").click();
  await topDialog(page).getByRole("button", { name: "Confirm" }).click();
  await gate.reached;
  await driveSession(page, ids["scout"] ?? "", [{ kind: "message", text: "Still surveying" }]);
  await page.clock.runFor(COVER_LIMIT_MS);
  await expect(activity).toContainText("Still surveying");
  gate.release();
  await expect(topDialog(page).getByText("closed", { exact: true })).toBeVisible();
});

/** The live streams the page holds open now. */
function openStreams(page: Page): () => number {
  const open = new Set<Request>();
  page.on("request", (r) => {
    if (remoteName(r.url())?.startsWith("watch") === true) open.add(r);
  });
  page.on("requestfinished", (r) => open.delete(r));
  page.on("requestfailed", (r) => open.delete(r));
  return () => open.size;
}

test("No stream per dialog", async ({ page }) => {
  const { ids } = await seedTimeline(page, "running");
  const streams = openStreams(page);
  await openDialog(page, "change", ids["per-ip-cap"]);
  await untilQuiet(streams);
  const withOne = streams();
  expect(withOne).toBeGreaterThan(0);
  await dialogGroup(page, "Origin")
    .getByRole("button", { name: /Rate limits/ })
    .click();
  await dialogGroup(page, "Sessions")
    .getByRole("button", { name: /session shaping/ })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(3);
  await expect(topDialog(page).getByRole("region", { name: "Activity" })).toBeVisible();
  await untilQuiet(streams);
  expect(streams()).toBe(withOne);
});
