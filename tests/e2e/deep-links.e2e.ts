import { expect, test, type Page } from "@playwright/test";
import { navigateInApp, resetFixture, seedProject } from "./support/fixture.ts";

/** Waits for the URL's `d` entries; the dialog count changes before kit commits the new URL. */
async function expectStack(
  page: Page,
  path: string | null,
  stack: readonly string[],
): Promise<void> {
  await expect
    .poll(() => {
      const url = new URL(page.url());
      return { path: path === null ? null : url.pathname, d: url.searchParams.getAll("d") };
    })
    .toEqual({ path, d: [...stack] });
}

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

const dialogs = (page: Page) => page.getByRole("dialog");
const top = (page: Page) => dialogs(page).last();
const crumbs = (page: Page) => top(page).getByRole("navigation", { name: "breadcrumb" });

test("reloading a deep link reopens the stack", async ({ page }) => {
  await page.goto("/?d=fixture:l1");
  await top(page)
    .getByRole("button", { name: /Spec l1/ })
    .click();
  await expect(dialogs(page)).toHaveCount(2);
  await page.reload();
  await expect(dialogs(page)).toHaveCount(2);
  await expect(crumbs(page)).toHaveText(/Fixture l1\s*›\s*Fixture l1-spec/);
});

test("shared link in another tab", async ({ page, context }) => {
  await page.goto("/?d=fixture:l2&d=fixture:l3");
  await expect(dialogs(page)).toHaveCount(2);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(dialogs(other)).toHaveCount(2);
  await expect(crumbs(other)).toHaveText(/Fixture l2\s*›\s*Fixture l3/);
});

test("malformed entries are ignored", async ({ page }) => {
  await page.goto("/?d=fixture:l4&d=bad&d=fixture:l5");
  await expect(dialogs(page)).toHaveCount(2);
  await expect(crumbs(page)).toHaveText(/Fixture l4\s*›\s*Fixture l5/);
});

test("opening adds a history entry", async ({ page }) => {
  await page.goto("/");
  const before = await page.evaluate(() => history.length);
  await navigateInApp(page, "/?d=fixture:l6");
  await expect(dialogs(page)).toHaveCount(1);
  await top(page)
    .getByRole("button", { name: /Spec l6/ })
    .click();
  await expect(dialogs(page)).toHaveCount(2);
  await expectStack(page, null, ["fixture:l6", "fixture:l6-spec"]);
  expect(await page.evaluate(() => history.length)).toBe(before + 2);
});

test("closing a deep-linked stack", async ({ page }) => {
  await page.goto("/");
  await page.goto("/?d=fixture:l7&d=fixture:l8");
  await expect(dialogs(page)).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(1);
  await expect(top(page).locator("h2", { hasText: "Fixture l7" })).toBeVisible();
  await expectStack(page, null, ["fixture:l7"]);
  await page.goBack();
  // Back leaves the deep-linked entry for the previous page instead of reopening l8.
  await expect(page).toHaveURL(/\/$/);
  await expect(dialogs(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Fixture l8" })).toHaveCount(0);
});

test("back after leaving the page keeps closing in the app", async ({ page }) => {
  const id = await seedProject(page);
  const path = `/projects/${id}`;
  await page.goto(`${path}?d=fixture:l9&d=fixture:l10`);
  await expect(dialogs(page)).toHaveCount(2);
  await navigateInApp(page, `${path}/specs`);
  await expect(dialogs(page)).toHaveCount(0);
  await page.goBack();
  await expect(dialogs(page)).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(1);
  await expectStack(page, path, ["fixture:l9"]);
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(0);
  await expectStack(page, path, []);
});
