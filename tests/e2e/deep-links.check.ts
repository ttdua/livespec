import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { navigateInApp } from "./support/navigate-in-app.ts";
import { seedProject } from "./support/projects-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { whenLoaded } from "../../e2e/pending.ts";
import { openSettled } from "./support/settled-page.ts";

/** Waits for the URL's `d` entries; the dialog count changes before kit commits the new URL. */
async function expectStack(
  screen: WebScreen,
  path: string | null,
  stack: readonly string[],
): Promise<void> {
  await expect
    .poll(async () => {
      const url = new URL(await screen.url());
      return { path: path === null ? null : url.pathname, d: url.searchParams.getAll("d") };
    })
    .toEqual({ path, d: [...stack] });
}

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const dialogs = (screen: WebScreen) => screen.getByRole("dialog");
const top = (screen: WebScreen) => dialogs(screen).last();
const crumbs = (screen: WebScreen) => top(screen).getByRole("navigation", "breadcrumb");
const relatedRow = (screen: WebScreen, title: string) =>
  top(screen).getByRole("button", new RegExp(title));

test("reloading a deep link reopens the stack", async ({ agent, screen }) => {
  await openSettled(screen, "/?d=fixture:l1");
  await expect(relatedRow(screen, "Spec l1")).toBeVisible();
  await agent.act("Click the related item Spec l1 in the open dialog");
  await expect(dialogs(screen)).toHaveCount(2);
  await screen.reload();
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(crumbs(screen)).toHaveText(/Fixture l1\s*›\s*Fixture l1-spec/);
});

test("shared link in another tab", async ({ context, screen }) => {
  await screen.navigate("/?d=fixture:l2&d=fixture:l3");
  await expect(dialogs(screen)).toHaveCount(2);
  const other = await context.newScreen();
  await other.navigate(await screen.url());
  await expect(dialogs(other)).toHaveCount(2);
  await expect(crumbs(other)).toHaveText(/Fixture l2\s*›\s*Fixture l3/);
});

test("malformed entries are ignored", async ({ screen }) => {
  await screen.navigate("/?d=fixture:l4&d=bad&d=fixture:l5");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(crumbs(screen)).toHaveText(/Fixture l4\s*›\s*Fixture l5/);
});

test("opening adds a history entry", async ({ agent, screen }) => {
  await openSettled(screen, "/");
  const before = await screen.evaluate(() => history.length);
  await navigateInApp(screen, "/?d=fixture:l6");
  await expect(dialogs(screen)).toHaveCount(1);
  await whenLoaded(screen);
  await expect(relatedRow(screen, "Spec l6")).toBeVisible();
  await agent.act("Click the related item Spec l6 in the open dialog");
  await expect(dialogs(screen)).toHaveCount(2);
  await expectStack(screen, null, ["fixture:l6", "fixture:l6-spec"]);
  expect(await screen.evaluate(() => history.length)).toBe(before + 2);
});

test("closing a deep-linked stack", async ({ agent, screen }) => {
  await openSettled(screen, "/");
  await openSettled(screen, "/?d=fixture:l7&d=fixture:l8");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(screen.getByRole("heading", "Fixture l8").first()).toBeVisible();
  await agent.act("Press the Escape key");
  await expect(dialogs(screen)).toHaveCount(1);
  await expect(
    screen.locator("h2", { within: top(screen) }).filter({ hasText: "Fixture l7" }),
  ).toBeVisible();
  await expectStack(screen, null, ["fixture:l7"]);
  await agent.act("Go back in the browser history");
  // Back leaves the deep-linked entry for the previous page instead of reopening l8.
  await expect(screen).toHaveURL(/\/$/);
  await expect(dialogs(screen)).toHaveCount(0);
  await expect(screen.getByRole("heading", "Fixture l8", { exact: false })).toHaveCount(0);
});

test("back after leaving the page keeps closing in the app", async ({ agent, screen }) => {
  const id = await seedProject(screen);
  const path = `/projects/${id}`;
  await openSettled(screen, `${path}?d=fixture:l9&d=fixture:l10`);
  await expect(dialogs(screen)).toHaveCount(2);
  await navigateInApp(screen, `${path}/specs`);
  await expect(dialogs(screen)).toHaveCount(0);
  await whenLoaded(screen);
  await expect(screen.getByRole("link", "Specs")).toHaveAttribute("aria-current", "page");
  await agent.act("Go back in the browser history");
  await expect(dialogs(screen)).toHaveCount(2);
  await whenLoaded(screen);
  await agent.act("Press the Escape key");
  await expect(dialogs(screen)).toHaveCount(1);
  await expectStack(screen, path, ["fixture:l9"]);
  await agent.act("Press the Escape key");
  await expect(dialogs(screen)).toHaveCount(0);
  await expectStack(screen, path, []);
});
