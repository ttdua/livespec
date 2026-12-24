import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { setRelatedRows } from "./support/dialogs-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { measureRequests } from "./support/tracking.ts";
import { seedUsage, usageCalls } from "./support/usage-seed.ts";

const ID = "rc";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

test("list cost does not grow with rows", async ({ launch, screen }) => {
  await seedUsage(screen);
  const measure = async (count: number) => {
    await setRelatedRows(screen, ID, count);
    return measureRequests(launch, screen, {
      path: `/?d=fixture:${ID}`,
      ready: async (page) => {
        const costs = page.locator("section", { within: page.getByRole("dialog").last() }).filter({
          hasText: "Costs",
        });
        await expect(page.locator("li", { within: costs })).toHaveCount(count);
        await expect(costs.getByText("…", { exact: false })).toHaveCount(0);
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

test("one and twenty days of usage cost the same requests", async ({ launch, screen }) => {
  const measure = async (days: 1 | 20) => {
    await resetFixture(screen);
    await seedUsage(screen, days);
    return measureRequests(launch, screen, {
      path: "/usage?window=30d",
      ready: async (page) => {
        await expect(page.getByRole("img").filter({ has: page.locator("title") })).toHaveCount(
          days,
        );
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
