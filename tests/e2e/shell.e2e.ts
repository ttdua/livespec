import { expect, test } from "@playwright/test";

test("unknown project", async ({ page }) => {
  const response = await page.goto("/projects/prj-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByText("Project not found")).toBeVisible();
});

test("malformed project id", async ({ page }) => {
  const response = await page.goto("/projects/not%20an%20id");
  expect(response?.status()).toBe(404);
  await expect(page.getByText("Project not found")).toBeVisible();
});
