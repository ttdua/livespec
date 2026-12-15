import { expect, test } from "@playwright/test";
import {
  fixtureLoads,
  resetFixture,
  seedProject,
  seedWaitingRequest,
  setRelatedRows,
} from "./support/fixture.ts";
import { stubNotification } from "./support/notification-stub.ts";
import { measureRequests, untilQuiet } from "./support/request-count.ts";

const ID = "rc";

test("a dialog makes the same requests for 1 and 20 related rows", async ({ browser, page }) => {
  await page.goto("/");
  const measure = async (count: number) => {
    await resetFixture(page);
    await setRelatedRows(page, ID, count);
    const { requests, serviceCalls } = await measureRequests(browser, page, {
      path: `/?d=fixture:${ID}`,
      ready: async (p) => {
        const dialog = p.getByRole("dialog").last();
        await expect(dialog.locator("h2", { hasText: `Fixture ${ID}` })).toBeVisible();
        await expect(dialog.getByText(`Work ${ID} ${count}`, { exact: true })).toBeVisible();
      },
      serviceCalls: fixtureLoads,
    });
    return { requests, loads: serviceCalls };
  };
  const one = await measure(1);
  const twenty = await measure(20);
  expect(one.requests).toBeGreaterThan(0);
  expect(one.loads).toBeGreaterThan(0);
  expect(twenty).toEqual(one);
});

test("Waiting requests do not add calls", async ({ browser, page }) => {
  await page.goto("/");
  const measure = async (count: number) => {
    await resetFixture(page);
    const id = await seedProject(page);
    for (let i = 0; i < count; i++) {
      await seedWaitingRequest(page, {
        projectId: id,
        requestId: `w${i}`,
        ask: `Ask ${i}`,
        whyNow: `Why ${i}`,
      });
    }
    const context = await browser.newContext({ baseURL: "http://127.0.0.1:4399" });
    try {
      await stubNotification(context, "granted");
      const probe = await context.newPage();
      const urls: string[] = [];
      probe.on("request", (r) => {
        if (r.url().includes("/_app/remote/")) urls.push(r.url());
      });
      await probe.goto(`/projects/${id}`);
      await expect(probe).toHaveTitle(new RegExp(`^\\(${count}\\) `));
      await expect(probe.getByText("Notifications on")).toBeVisible();
      await untilQuiet(() => urls.length);
      return { total: urls.length, feed: urls.filter((u) => u.includes("newlyWaiting")).length };
    } finally {
      await context.close();
    }
  };
  const one = await measure(1);
  const ten = await measure(10);
  expect(one.feed).toBeGreaterThan(0);
  expect(ten).toEqual(one);
});
