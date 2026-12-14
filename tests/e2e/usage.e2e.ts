import { expect, test, type BrowserContext } from "@playwright/test";
import {
  getUsageCostsStatus,
  resetFixture,
  seedUsage,
  whenHydrated,
  type SeededUsage,
} from "./support/fixture.ts";

const MESSAGE = "Settings changed since they were loaded. Reload and try again.";

let seeded: SeededUsage;

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
  seeded = await seedUsage(page);
});

test("Stale retention form", async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    const open = async () => {
      const context = await browser.newContext();
      contexts.push(context);
      return context.newPage();
    };
    const a = await open();
    const b = await open();
    await b.goto("/usage");
    await whenHydrated(b);
    const retentionB = b.getByLabel("Retention (days)");
    await expect(retentionB).toHaveValue("92");

    await a.goto("/usage");
    await whenHydrated(a);
    await a.getByLabel("Retention (days)").fill("30");
    await a.getByRole("button", { name: "Save" }).click();
    await expect(a.getByLabel("Retention (days)")).toHaveValue("30");

    await retentionB.fill("60");
    await b.getByRole("button", { name: "Save" }).click();
    await expect(b.getByText(MESSAGE)).toBeVisible();

    await b.reload();
    await expect(b.getByLabel("Retention (days)")).toHaveValue("30");
  } finally {
    for (const context of contexts) await context.close();
  }
});

test("Unknown time zone", async ({ page }) => {
  expect(
    await getUsageCostsStatus(page, { window: "7d", timeZone: "Mars/Base", groupBy: "day" }),
  ).toBe(400);
});

test("Malformed filter is ignored", async ({ page }) => {
  await page.goto("/usage?project=not-an-id");
  await expect(page.getByRole("combobox", { name: "Project" })).toHaveValue("");
  await expect(page.getByRole("option", { name: "All projects", selected: true })).toBeAttached();
  await expect(page.getByText("$10.00")).toBeVisible();
});

test("State survives a reload", async ({ page }) => {
  await page.goto("/usage?view=breakdown&window=30d&by=model");
  const expectState = async () => {
    await expect(page.getByRole("button", { name: "Breakdown" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("button", { name: "30d" })).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/by=model/);
    await expect(page.getByLabel("Break down by")).toHaveValue("model");
  };
  await expectState();
  await page.reload();
  await expectState();
});

test("Every metric group is shown", async ({ page }) => {
  const empty = seeded.projects.find((p) => p.name === "acme/empty");
  if (empty === undefined) throw new Error("seeded usage has no acme/empty project");
  await page.goto(`/usage?window=24h&project=${empty.id}&view=breakdown`);
  const titles = ["Cost", "Units", "Reviews and decider", "Cache", "Tier mix", "Time"];
  for (const title of titles) {
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
  // With a project filter the tier mix also lists the project mode's target: not a measured value.
  const values = page.locator(
    "dl:not(:has(dt:text-is('Target'))) dd, dl:has(dt:text-is('Target')) dt:text-is('Actual') + dd",
  );
  await expect(values.first()).toBeVisible();
  for (const text of await values.allTextContents()) expect(text.trim()).toBe("No data");
});
