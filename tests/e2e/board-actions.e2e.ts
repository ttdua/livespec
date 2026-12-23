import { expect, test } from "@playwright/test";
import {
  boardCalls,
  boardFailure,
  boardRowUpdatedAt,
  resetFixture,
  seedBoard,
  setBoardSignal,
  whenHydrated,
} from "./support/fixture.ts";
import { openLoaded } from "./support/loaded-page.ts";

test("Start from the board / Refused start keeps the row", async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  const { projectId } = await seedBoard(page, "missing-pack");
  await page.goto(`/projects/${projectId}`);
  const row = page.getByRole("listitem").filter({ hasText: "per-ip-cap" });
  await whenHydrated(page);
  await row.getByRole("button", { name: "Start per-ip-cap" }).click();
  await expect(row.getByRole("alert")).toBeVisible();
  await expect(
    page.locator("details", { hasText: "Not started" }).getByText("per-ip-cap"),
  ).toBeVisible();
  await expect(row.getByRole("button", { name: "Start per-ip-cap" })).toBeVisible();
});

test("Board actions / Change of another project", async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  const mine = await seedBoard(page, "phases-only");
  const foreign = await seedBoard(page, "flow-order");
  const failure = await boardFailure(page, "startChange", {
    projectId: mine.projectId,
    changeId: foreign.ids["per-ip-cap"] ?? "",
  });
  expect(failure?.status).toBe(404);
  await page.goto(`/projects/${foreign.projectId}`);
  const group = page.locator("details", { hasText: "Not started" });
  await expect(group.getByText("per-ip-cap")).toBeVisible();
});

test("Board read / Unknown project", async ({ page }) => {
  await page.goto("/");
  const failure = await boardFailure(page, "getBoard", "no-such-project");
  expect(failure).toEqual({ status: 404, message: "Project not found" });
});

test("Time since the last update / Time advances without a request", async ({ browser, page }) => {
  await page.goto("/");
  await resetFixture(page);
  const { projectId } = await seedBoard(page, "phases-only");
  const updatedAt = Date.parse(await boardRowUpdatedAt(page, projectId, "search-index"));
  const context = await browser.newContext();
  try {
    const clocked = await context.newPage();
    await clocked.clock.install({ time: updatedAt + 59 * 60_000 });
    await openLoaded(clocked, `/projects/${projectId}`, ["waitingForYou", "watchBoard"]);
    const row = clocked.getByRole("listitem").filter({ hasText: "search-index" });
    await expect(row.getByText("59m")).toBeVisible();
    const urls: string[] = [];
    clocked.on("request", (r) => {
      if (r.url().includes("/_app/remote/")) urls.push(r.url());
    });
    await clocked.clock.runFor(60_000);
    await expect(row.getByText("1h")).toBeVisible();
    expect(urls).toEqual([]);
  } finally {
    await context.close();
  }
  expect((await boardCalls(page)).reads).toBeGreaterThan(0);
});

test("Board actions / Signal during a refused start still shows", async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  const { projectId, ids } = await seedBoard(page, "missing-pack");
  await page.goto(`/projects/${projectId}`);
  const row = page.getByRole("listitem").filter({ hasText: "per-ip-cap" });
  await whenHydrated(page);
  // Hold the command's response so the signal lands while the command is in flight.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let intercepted = false;
  await page.route("**/_app/remote/*/startChange", async (route) => {
    intercepted = true;
    await held;
    await route.continue();
  });
  await row.getByRole("button", { name: "Start per-ip-cap" }).click();
  await expect.poll(() => intercepted).toBe(true);
  await setBoardSignal(page, {
    projectId,
    changeId: ids["per-ip-cap"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  release();
  await expect(row.getByRole("alert")).toBeVisible();
  await expect(row.getByRole("img", { name: "Waiting for you" })).toBeVisible();
});
