import { expect, test, type Page } from "@playwright/test";
import { remoteName, remoteRequests, settled } from "./support/chat.ts";
import {
  driveChange,
  driveSession,
  resetFixture,
  seedProject,
  seedTimeline,
  timelineCalls,
} from "./support/fixture.ts";
import {
  actionButton,
  dialogGroup,
  failNext,
  gateRequests,
  openDialog,
  remoteStatus,
  timelineList,
  topDialog,
} from "./support/timeline.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

const resources = (page: Page) =>
  settled(() => page.evaluate(() => performance.getEntriesByType("resource").length));

test("Action updates in the same request", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  await openDialog(page, "change", ids["per-ip-cap"]);
  await expect(actionButton(page, "Pause")).toBeVisible();
  await resources(page);
  const requests = remoteRequests(page);
  await actionButton(page, "Pause").click();
  await expect(timelineList(page).getByRole("button", { name: "Paused" })).toBeVisible();
  await expect(actionButton(page, "Resume")).toBeVisible();
  await resources(page);
  expect(requests.names().filter((n) => n === "runTimelineAction")).toHaveLength(1);
  expect(requests.names()).not.toContain("getTimeline");
  expect(requests.names()).not.toContain("getItem");
});

test("Old change link opens the dialog", async ({ page }) => {
  const { projectId, ids } = await seedTimeline(page, "shaping-approved");
  for (const [kind, id, title] of [
    ["change", ids["login-hardening"], "login-hardening"],
    ["shaping", ids["Login review"], "Login review"],
  ] as const) {
    const path = `/projects/${projectId}/${kind}s/${id}`;
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(decodeURIComponent(response.headers()["location"] ?? "")).toContain(`d=${kind}:${id}`);
    await page.goto(path);
    await expect(page.getByRole("dialog", { name: title })).toBeVisible();
  }
});

test("Item of another project", async ({ page }) => {
  const { ids } = await seedTimeline(page, "shaping-approved");
  const other = await seedProject(page, "other");
  for (const path of [
    `changes/${ids["login-hardening"]}`,
    `shapings/${ids["Login review"]}`,
    "changes/change_nope",
  ]) {
    const response = await page.request.get(`/projects/${other}/${path}`, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
  }
});

test("Older activity loads on request: a failed page is read again", async ({ page }) => {
  const { ids } = await seedTimeline(page, "activity");
  await openDialog(page, "session", ids["main"]);
  const rows = topDialog(page)
    .getByRole("list", { name: "Activity", exact: true })
    .getByRole("listitem");
  const older = topDialog(page).getByRole("button", { name: "Load older" });
  const failed = topDialog(page).getByText("Older activity could not be loaded");
  await expect(rows).toHaveCount(50);
  await resources(page);
  await failNext(page, "getActivity");
  await older.click();
  await expect(failed).toBeVisible();
  await expect(rows).toHaveCount(50);
  await older.click();
  await expect(rows).toHaveCount(100);
  await expect(failed).toHaveCount(0);
});

test("Malformed argument", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  const before = (await timelineCalls(page)).reads;
  expect(await remoteStatus(page, "getActivity", { sessionId: ids["main"], limit: 1000 })).toBe(
    400,
  );
  expect(await remoteStatus(page, "getActivity", { sessionId: "not a session id" })).toBe(400);
  expect((await timelineCalls(page)).reads).toBe(before);
});

test("Unknown item", async ({ page }) => {
  await seedTimeline(page, "idle");
  const unknown = { kind: "change", id: "change_nope", action: "pause" };
  expect(await remoteStatus(page, "runTimelineAction", unknown)).toBe(404);
});

test("Change closed meanwhile", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  await openDialog(page, "change", ids["per-ip-cap"]);
  await resources(page);
  // The click reaches the server only after the merge, while the dialog still offers `Pause`.
  const gate = await gateRequests(page, "runTimelineAction");
  await actionButton(page, "Pause").click();
  await gate.reached;
  await driveChange(page, ids["per-ip-cap"] ?? "", "merge");
  await expect(actionButton(page, "Pause")).toBeVisible();
  gate.release();
  await expect(topDialog(page).getByRole("alert")).toHaveText("the change is closed");
  await expect(dialogGroup(page, "Actions")).toHaveCount(0);
});

test("Refused actions: a second click sends nothing", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  await openDialog(page, "change", ids["per-ip-cap"]);
  await resources(page);
  const gate = await gateRequests(page, "runTimelineAction");
  const sent: string[] = [];
  page.on("request", (r) => {
    if (remoteName(r.url()) === "runTimelineAction") sent.push(r.url());
  });
  await actionButton(page, "Pause").dblclick();
  await gate.reached;
  gate.release();
  await expect(actionButton(page, "Resume")).toBeVisible();
  await resources(page);
  expect(sent).toHaveLength(1);
  await expect(topDialog(page).getByRole("alert")).toHaveCount(0);
});

const sessionState = (page: Page) =>
  topDialog(page).locator("dl > div").filter({ hasText: "State" });

test("Interrupt without a running turn", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  const interrupt = { kind: "change", id: ids["per-ip-cap"], action: "interrupt" };
  expect(await remoteStatus(page, "runTimelineAction", interrupt)).toBe(409);
  await openDialog(page, "change", ids["per-ip-cap"]);
  await expect(timelineList(page).getByRole("button", { name: /^Define/ })).toBeVisible();
  await expect(timelineList(page).getByRole("button", { name: "Interrupted" })).toHaveCount(0);
});

test("Shaping with a live session", async ({ page }) => {
  const { ids } = await seedTimeline(page, "shaping");
  await driveSession(page, ids["session"] ?? "", [{ kind: "finish-turn" }]);
  await openDialog(page, "session", ids["session"]);
  await expect(sessionState(page)).toContainText("idle");
  const open = { kind: "shaping", id: ids["Rate limits"], action: "new-session" };
  expect(await remoteStatus(page, "runTimelineAction", open)).toBe(409);
  await openDialog(page, "shaping", ids["Rate limits"]);
  await expect(
    dialogGroup(page, "Sessions").getByRole("button", { name: /^session / }),
  ).toHaveCount(1);
});

test("Main session cannot be stopped", async ({ page }) => {
  const { ids } = await seedTimeline(page, "idle");
  await openDialog(page, "session", ids["main"]);
  await expect(sessionState(page)).toContainText("idle");
  expect(await remoteStatus(page, "stopSession", { sessionId: ids["main"] })).toBe(409);
  await openDialog(page, "session", ids["main"]);
  await expect(sessionState(page)).toContainText("idle");
});
