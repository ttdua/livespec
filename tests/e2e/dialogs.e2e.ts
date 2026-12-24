import { expect, test, type Page } from "@playwright/test";
import { driveChange, navigateInApp, resetFixture, seedTimeline } from "./support/fixture.ts";

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

const dialogs = (page: Page) => page.getByRole("dialog");
const top = (page: Page) => dialogs(page).last();
const row = (page: Page, title: string) =>
  top(page).getByRole("button", { name: new RegExp(title) });

test("fixture kind on the dev server", async ({ page }) => {
  await page.goto("/?d=fixture:a");
  await expect(dialogs(page)).toHaveCount(1);
  await expect(top(page).locator("h2", { hasText: "Fixture a" })).toBeVisible();
});

test("related groups in fixed order", async ({ page }) => {
  await page.goto("/?d=fixture:d1");
  const groups = top(page).locator("[data-slot=collapsible-trigger]");
  await expect(groups).toHaveText(["Spec", "Work", "Origin"]);
  await expect(top(page).getByText("None")).toHaveCount(1);
  const work = top(page).locator("[data-slot=collapsible]").nth(1);
  await expect(work).toContainText("None");
});

test("related row content", async ({ page }) => {
  await page.goto("/?d=fixture:d2");
  const spec = row(page, "Spec d2");
  await expect(spec).toContainText("fixture");
  await expect(spec).toContainText("Spec d2");
  await expect(spec).toContainText("open");
});

test("unknown kind", async ({ page }) => {
  await page.goto("/?d=nothing:x1");
  await expect(top(page).getByText("Not found")).toBeVisible();
  await expect(top(page)).toContainText("nothing");
  await expect(top(page)).toContainText("x1");
});

test("missing item", async ({ page }) => {
  const { removeFixture } = await import("./support/fixture.ts");
  await removeFixture(page, "gone-1");
  await page.goto("/?d=fixture:gone-1");
  await expect(top(page).getByText("Not found")).toBeVisible();
  await expect(top(page)).toContainText("fixture");
  await expect(top(page)).toContainText("gone-1");
});

test("related item stacks on top", async ({ page }) => {
  await page.goto("/?d=fixture:s1");
  await row(page, "Spec s1").click();
  await expect(dialogs(page)).toHaveCount(2);
  await expect(top(page).locator("h2", { hasText: "Fixture s1-spec" })).toBeVisible();
  await expect(dialogs(page).first()).toBeVisible();
  await expect(dialogs(page).first().locator("h2", { hasText: "Fixture s1" })).toBeVisible();
  await expect(dialogs(page).first()).toHaveClass(/opacity-90/);
});

test("lower dialogs are inert", async ({ page }) => {
  await page.goto("/?d=fixture:i1&d=fixture:i2");
  await expect(dialogs(page)).toHaveCount(2);
  const lower = dialogs(page).first();
  await expect(lower).toHaveJSProperty("inert", true);
  await expect(top(page)).toHaveJSProperty("inert", false);
  await expect(
    lower.getByRole("button", { name: "Submit" }).click({ timeout: 500 }),
  ).rejects.toThrow();
  await expect(dialogs(page)).toHaveCount(2);
});

test("crumbs list the stack", async ({ page }) => {
  await page.goto("/?d=fixture:q2&d=fixture:u3&d=fixture:c12");
  await expect(top(page).getByRole("navigation", { name: "breadcrumb" })).toHaveText(
    /Fixture q2\s*›\s*Fixture u3\s*›\s*Fixture c12/,
  );
});

test("crumb returns to a dialog", async ({ page }) => {
  await page.goto("/?d=fixture:k1&d=fixture:k2&d=fixture:k3");
  await top(page).getByRole("link", { name: "Fixture k1" }).click();
  await expect(dialogs(page)).toHaveCount(1);
  await expect(top(page).locator("h2", { hasText: "Fixture k1" })).toBeVisible();
});

test("escape closes only the top", async ({ page }) => {
  await page.goto("/?d=fixture:e1&d=fixture:e2&d=fixture:e3");
  await expect(dialogs(page)).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(2);
  await expect(top(page).locator("h2", { hasText: "Fixture e2" })).toBeVisible();
});

test("back closes the top", async ({ page }) => {
  await page.goto("/");
  await navigateInApp(page, "/?d=fixture:b1");
  await expect(dialogs(page)).toHaveCount(1);
  await row(page, "Spec b1").click();
  await expect(dialogs(page)).toHaveCount(2);
  await page.goBack();
  await expect(dialogs(page)).toHaveCount(1);
  await expect(top(page).locator("h2", { hasText: "Fixture b1" })).toBeVisible();
});

test("escape inside a menu", async ({ page }) => {
  await page.goto("/?d=fixture:m1");
  await top(page).getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(dialogs(page)).toHaveCount(1);
});

test("closing the top restores the one below", async ({ page }) => {
  await page.goto("/?d=fixture:r1");
  await expect(top(page).locator("h2", { hasText: "Fixture r1" })).toBeVisible();
  await top(page).getByLabel("Notes").fill("keep me");
  await top(page).locator("[data-slot=collapsible-trigger]").first().click();
  await expect(top(page).getByText("Spec r1")).toBeHidden();
  const viewport = top(page).locator("[data-slot=scroll-area-viewport]").first();
  await viewport.evaluate((el) => (el.scrollTop = 400));
  const scrolled = await viewport.evaluate((el) => el.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  await row(page, "Origin r1").click();
  await expect(dialogs(page)).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(1);
  await expect(top(page).getByLabel("Notes")).toHaveValue("keep me");
  await expect(top(page).getByText("Spec r1")).toBeHidden();
  await expect(top(page).getByText("Origin r1")).toBeVisible();
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBe(scrolled);
});

test("dialog is named after its item", async ({ page }) => {
  await page.goto("/?d=fixture:d9");
  await expect(page.getByRole("dialog", { name: "Fixture d9" })).toBeVisible();
});

test("Live kind reloads by itself", async ({ page }) => {
  await page.goto("/");
  const { ids } = await seedTimeline(page, "idle");
  await page.goto(`/?d=change:${ids["per-ip-cap"]}`);
  const status = top(page).locator("h2 + p").last();
  await expect(status).not.toContainText("done");
  await driveChange(page, ids["per-ip-cap"] ?? "", "merge");
  await expect(status).toContainText("done");
  await expect(top(page).getByText("Content changed")).toHaveCount(0);
});

test("Row of a kind without a dialog", async ({ page }) => {
  await page.goto("/");
  const { ids } = await seedTimeline(page, "shaping");
  await page.goto(`/?d=shaping:${ids["Rate limits"]}`);
  const findings = top(page).getByRole("group", { name: "Findings" });
  await expect(findings).toContainText("finding");
  await expect(findings).toContainText("The limit is checked per request");
  await expect(findings).toContainText("confirmed");
  // The group's own trigger is the only control: the row cannot be activated.
  await expect(findings.getByRole("button")).toHaveText(["Findings"]);
  await expect(findings.getByRole("link")).toHaveCount(0);
});

test("Spec item without a living version", async ({ page }) => {
  await page.goto("/");
  const { ids } = await seedTimeline(page, "loop");
  await page.goto(`/?d=change:${ids["per-ip-cap"]}`);
  const delta = top(page).getByRole("group", { name: "Spec delta" });
  const added = delta
    .locator("[data-slot=collapsible-content] > *")
    .filter({ hasText: "Cap (add)" });
  await expect(added.getByText("requirement", { exact: true })).toBeVisible();
  await expect(added.getByText("Cap (add)", { exact: true })).toBeVisible();
  // Asked of the group: a row that is itself the control has none inside it.
  await expect(delta.getByRole("button", { name: /Cap \(add\)/ })).toHaveCount(0);
  await expect(delta.getByRole("link", { name: /Cap \(add\)/ })).toHaveCount(0);
});

test("Row of a kind without a dialog: the shell's own row", async ({ page }) => {
  await page.goto("/?d=fixture:no-dialog");
  const origin = top(page).locator("[data-slot=collapsible]").nth(2);
  const unregistered = origin
    .locator("[data-slot=collapsible-content] > *")
    .filter({ hasText: "Note no-dialog" });
  await expect(unregistered.getByText("memo", { exact: true })).toBeVisible();
  await expect(unregistered.getByText("Note no-dialog", { exact: true })).toBeVisible();
  await expect(unregistered.getByText("open", { exact: true })).toBeVisible();
  // Asked of the group: a row that is itself the control has none inside it.
  await expect(origin.getByRole("button", { name: /Note no-dialog/ })).toHaveCount(0);
  await expect(origin.getByRole("link", { name: /Note no-dialog/ })).toHaveCount(0);
});
