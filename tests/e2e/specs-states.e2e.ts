import { expect, test } from "@playwright/test";
import { seedProject, seedSpecs, whenHydrated } from "./support/fixture.ts";

test("a project without docs reads None in every section", async ({ page }) => {
  const id = await seedProject(page, "specs-empty");
  await page.goto(`/projects/${id}/specs`);
  await whenHydrated(page);
  await expect(page.getByRole("heading", { name: "Capabilities" })).toBeVisible();
  await expect(page.getByRole("main").getByText("None", { exact: true })).toHaveCount(5);
});

test("a removed item opens the not found dialog", async ({ page }) => {
  const id = await seedSpecs(page, "specs-missing");
  await page.goto(`/?d=spec-term:${id}~missing`);
  const dialog = page.getByRole("dialog").last();
  await expect(dialog.getByText("Not found")).toBeVisible();
  await expect(dialog).toContainText("spec-term");
  await expect(dialog).toContainText("missing");
});
