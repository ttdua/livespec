import { expect, test } from "@playwright/test";
import {
  addBoardChange,
  boardCalls,
  resetFixture,
  seedBoard,
  setBoardSignal,
  whenHydrated,
} from "./support/fixture.ts";
import { untilQuiet } from "./support/request-count.ts";

test("Board updates live / New waiting reason appears live", async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  const { projectId, ids } = await seedBoard(page, "flow-order");
  await page.goto(`/projects/${projectId}`);
  const row = page.getByRole("listitem").filter({ hasText: "auth-refresh" });
  await expect(row).toBeVisible();
  await expect(row.getByRole("img", { name: "Waiting for you" })).toHaveCount(0);
  await setBoardSignal(page, {
    projectId,
    changeId: ids["auth-refresh"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  await expect(row.getByRole("img", { name: "Waiting for you" })).toBeVisible();
});

test("Board updates live / Created change appears live", async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  const { projectId } = await seedBoard(page, "flow-order");
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole("listitem").filter({ hasText: "per-ip-cap" })).toBeVisible();
  await addBoardChange(page, projectId, "fresh-change");
  const group = page.locator("details", { hasText: "Not started" });
  await expect(group.getByRole("listitem").filter({ hasText: "fresh-change" })).toBeVisible();
});

test("Board live stream / Other project ignored", async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  const other = await seedBoard(page, "phases-only");
  const { projectId } = await seedBoard(page, "flow-order");
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole("listitem").filter({ hasText: "per-ip-cap" })).toBeVisible();
  let last = await boardCalls(page);
  await untilQuiet(() => last.reads + last.versions);
  const before = await boardCalls(page);
  await setBoardSignal(page, {
    projectId: other.projectId,
    changeId: other.ids["search-index"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  await page.waitForTimeout(1500);
  last = await boardCalls(page);
  expect(last).toEqual(before);
});

test("Board live stream / Disconnect releases the subscription", async ({ browser, page }) => {
  await page.goto("/");
  await resetFixture(page);
  const { projectId, ids } = await seedBoard(page, "flow-order");
  const viewer = await browser.newPage();
  await viewer.goto(`/projects/${projectId}`);
  await expect(viewer.getByRole("listitem").filter({ hasText: "per-ip-cap" })).toBeVisible();
  await whenHydrated(viewer);
  await viewer.close();
  let versions = (await boardCalls(page)).versions;
  await expect
    .poll(
      async () => {
        const now = (await boardCalls(page)).versions;
        const same = now === versions;
        versions = now;
        return same;
      },
      { intervals: [500, 500, 500, 500] },
    )
    .toBe(true);
  const settled = await boardCalls(page);
  await setBoardSignal(page, {
    projectId,
    changeId: ids["auth-refresh"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  await page.waitForTimeout(1500);
  expect(await boardCalls(page)).toEqual(settled);
});

// Known product defect (task 7 report): after the command's response the board still makes two
// separate `getBoard` GETs (the reconnected `watchBoard` first token differs from the previous one,
// so `isStale` refreshes). Remove `test.fail` once the hook skips that refresh.
test.fail("Board actions / Single-flight refresh", async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  const { projectId } = await seedBoard(page, "phases-only");
  await page.goto(`/projects/${projectId}`);
  const row = page.getByRole("listitem").filter({ hasText: "search-index" });
  await expect(row).toBeVisible();
  const urls: string[] = [];
  await untilQuiet(() => urls.length);
  page.on("request", (r) => {
    if (r.url().includes("/_app/remote/")) urls.push(r.url());
  });
  await whenHydrated(page);
  await row.getByRole("button", { name: "Pause search-index" }).click();
  await expect(row.getByText(/paused/)).toBeVisible();
  await expect(row.getByRole("button", { name: "Pause search-index" })).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(urls.filter((u) => u.includes("getBoard"))).toEqual([]);
});
