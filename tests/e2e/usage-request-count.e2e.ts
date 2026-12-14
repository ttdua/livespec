import { expect, test } from "@playwright/test";
import { resetFixture, seedUsage, setRelatedRows, usageCalls } from "./support/fixture.ts";
import { measureRequests } from "./support/request-count.ts";

const ID = "rc";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

test("list cost does not grow with rows", async ({ browser, page }) => {
  await seedUsage(page);
  const measure = async (count: number) => {
    await setRelatedRows(page, ID, count);
    return measureRequests(browser, page, {
      path: `/?d=fixture:${ID}`,
      ready: async (p) => {
        const costs = p.getByRole("dialog").last().locator("section", { hasText: "Costs" });
        await expect(costs.locator("li")).toHaveCount(count);
        await expect(costs.getByText("…")).toHaveCount(0);
      },
      serviceCalls: usageCalls,
    });
  };
  const one = await measure(1);
  const twenty = await measure(20);
  expect(one.requests).toBeGreaterThan(0);
  expect(one.serviceCalls).toBeGreaterThan(0);
  expect(twenty).toEqual(one);
});

test("one and twenty days of usage cost the same requests", async ({ browser, page }) => {
  const measure = async (days: 1 | 20) => {
    await resetFixture(page);
    await seedUsage(page, days);
    return measureRequests(browser, page, {
      path: "/usage?window=30d",
      ready: async (p) => {
        await expect(p.getByRole("img").filter({ has: p.locator("title") })).toHaveCount(days);
      },
      serviceCalls: usageCalls,
    });
  };
  const one = await measure(1);
  const twenty = await measure(20);
  expect(one.requests).toBeGreaterThan(0);
  expect(one.serviceCalls).toBeGreaterThan(0);
  expect(twenty).toEqual(one);
});
