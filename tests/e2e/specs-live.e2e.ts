import { expect, test, type Page } from "@playwright/test";
import { seedSpecs, whenHydrated, writeSpecDelta } from "./support/fixture.ts";

const top = (page: Page) => page.getByRole("dialog").last();

test("a new badge appears live", async ({ page }) => {
  const id = await seedSpecs(page, "live-badge");
  await page.goto(`/projects/${id}/specs`);
  const row = page.getByRole("button", { name: /rate-limit/ });
  await expect(row).toBeVisible();
  await expect(row.getByText("Being changed by live-badge-change")).toHaveCount(0);
  await writeSpecDelta(page, id, "live-badge-change", "change-requirement", "Burst", false);
  await expect(row.getByText("Being changed by live-badge-change")).toBeVisible();
});

test("a merged version appears live", async ({ page }) => {
  const id = await seedSpecs(page, "live-merged");
  await page.goto(`/projects/${id}/specs`);
  await expect(page.getByLabel("Search glossary")).toBeVisible();
  await expect(page.getByRole("button", { name: /Quota/ })).toHaveCount(0);
  await writeSpecDelta(page, id, "add-quota", "add-term", "Quota", true);
  await expect(page.getByRole("button", { name: /Quota/ })).toBeVisible();
});

test("an open dialog notices a new badge", async ({ page }) => {
  const id = await seedSpecs(page, "live-dialog");
  await page.goto(`/projects/${id}/specs`);
  await whenHydrated(page);
  await page.getByRole("button", { name: /rate-limit/ }).click();
  await top(page).getByRole("button", { name: /Burst/ }).click();
  await expect(top(page).locator("h2", { hasText: "Burst" })).toBeVisible();
  await writeSpecDelta(page, id, "touch-burst", "change-requirement", "Burst", false);
  await expect(top(page).getByText("Content changed")).toBeVisible();
  await top(page).getByRole("button", { name: "Reload" }).click();
  await expect(top(page).getByText("Being changed by touch-burst")).toBeVisible();
});
