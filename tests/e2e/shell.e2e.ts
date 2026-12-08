import { expect, test } from "@playwright/test";
import { seedProject, setAttention } from "./support/fixture.ts";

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

test("default view is Changes", async ({ page }) => {
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await expect(page.getByText("acme/demo")).toBeVisible();
  const links = page.getByRole("navigation", { name: "Project views" }).getByRole("link");
  await expect(links).toHaveText(["Shapings", "Changes", "Specs"]);
  await expect(page.getByRole("link", { name: "Changes" })).toHaveAttribute("aria-current", "page");
});

test("switching views", async ({ page }) => {
  const id = await seedProject(page);
  await page.goto(`/projects/${id}`);
  await page.getByRole("link", { name: "Specs" }).click();
  await expect(page).toHaveURL(`/projects/${id}/specs`);
  await expect(page.getByRole("link", { name: "Specs" })).toHaveAttribute("aria-current", "page");
});

test("badge shows the count", async ({ page }) => {
  const id = await seedProject(page);
  await setAttention(page, id, 2);
  await page.goto(`/projects/${id}`);
  await expect(page.getByText("2 waiting for you")).toBeVisible();
});

test("badge hidden at zero", async ({ page }) => {
  const id = await seedProject(page);
  await setAttention(page, id, 0);
  await page.goto(`/projects/${id}`);
  await expect(page.getByText("acme/demo")).toBeVisible();
  await expect(page.getByText(/waiting for you/)).toHaveCount(0);
});
