import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { removeFixture } from "./support/dialogs-seed.ts";
import { navigateInApp } from "./support/navigate-in-app.ts";
import { whenHydrated } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openSettled } from "./support/settled-page.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const dialogs = (screen: WebScreen) => screen.getByRole("dialog");
const top = (screen: WebScreen) => dialogs(screen).last();
const row = (screen: WebScreen, title: string) =>
  top(screen).getByRole("button", new RegExp(title));
const heading = (screen: WebScreen, within: ReturnType<typeof top>, title: string) =>
  screen.locator("h2", { within }).filter({ hasText: title });

/** Opens the stack and waits until its top dialog shows its content, so an agent step can start. */
async function openStack(screen: WebScreen, path: string, title: string): Promise<void> {
  await openSettled(screen, path);
  await expect(heading(screen, top(screen), title)).toBeVisible();
}

/** The scroll offset of the main panel of the top dialog. */
function mainScroll(screen: WebScreen): Promise<number> {
  return screen.evaluate(
    () =>
      [...document.querySelectorAll("[role=dialog]")]
        .at(-1)
        ?.querySelector("[data-slot=scroll-area-viewport]")?.scrollTop ?? -1,
  );
}

async function scrollMainTo(screen: WebScreen, offset: number): Promise<void> {
  await screen.evaluate((to: number) => {
    [...document.querySelectorAll("[role=dialog]")]
      .at(-1)
      ?.querySelector("[data-slot=scroll-area-viewport]")
      ?.scrollTo(0, to);
    return null;
  }, offset);
}

test("fixture kind on the dev server", async ({ screen }) => {
  await screen.navigate("/?d=fixture:a");
  await expect(dialogs(screen)).toHaveCount(1);
  await expect(heading(screen, top(screen), "Fixture a")).toBeVisible();
});

test("related groups in fixed order", async ({ screen }) => {
  await screen.navigate("/?d=fixture:d1");
  const groups = screen.locator("[data-slot=collapsible-trigger]", { within: top(screen) });
  await expect(groups).toHaveText(["Spec", "Work", "Origin"]);
  await expect(top(screen).getByText("None", { exact: false })).toHaveCount(1);
  const work = screen.locator("[data-slot=collapsible]", { within: top(screen) }).nth(1);
  await expect(work).toContainText("None");
});

test("related row content", async ({ screen }) => {
  await screen.navigate("/?d=fixture:d2");
  const spec = row(screen, "Spec d2");
  await expect(spec).toContainText("fixture");
  await expect(spec).toContainText("Spec d2");
  await expect(spec).toContainText("open");
});

test("unknown kind", async ({ screen }) => {
  await screen.navigate("/?d=nothing:x1");
  await expect(top(screen).getByText("Not found", { exact: false })).toBeVisible();
  await expect(top(screen)).toContainText("nothing");
  await expect(top(screen)).toContainText("x1");
});

test("missing item", async ({ screen }) => {
  await removeFixture(screen, "gone-1");
  await screen.navigate("/?d=fixture:gone-1");
  await expect(top(screen).getByText("Not found", { exact: false })).toBeVisible();
  await expect(top(screen)).toContainText("fixture");
  await expect(top(screen)).toContainText("gone-1");
});

test("related item stacks on top", async ({ agent, screen }) => {
  await openStack(screen, "/?d=fixture:s1", "Fixture s1");
  await agent.act("Click the related item Spec s1 in the open dialog");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(heading(screen, top(screen), "Fixture s1-spec")).toBeVisible();
  await expect(dialogs(screen).first()).toBeVisible();
  await expect(heading(screen, dialogs(screen).first(), "Fixture s1")).toBeVisible();
  await expect(dialogs(screen).first()).toHaveClass(/opacity-90/);
});

test("lower dialogs are inert", async ({ screen }) => {
  await screen.navigate("/?d=fixture:i1&d=fixture:i2");
  await whenHydrated(screen);
  await expect(dialogs(screen)).toHaveCount(2);
  const lower = dialogs(screen).first();
  await expect(lower).toHaveAttribute("inert");
  await expect(top(screen)).not.toHaveAttribute("inert");
  await expect(lower.getByRole("button", "Submit")).toBeEnabled();
  await expect(lower.getByRole("button", "Submit").click({ timeout: 500 })).rejects.toThrow();
  await expect(dialogs(screen)).toHaveCount(2);
});

test("crumb returns to a dialog", async ({ agent, screen }) => {
  await openStack(screen, "/?d=fixture:k1&d=fixture:k2&d=fixture:k3", "Fixture k3");
  await expect(top(screen).getByRole("link", "Fixture k1")).toBeVisible();
  await agent.act("Click the first crumb Fixture k1 in the breadcrumb");
  await expect(dialogs(screen)).toHaveCount(1);
  await expect(heading(screen, top(screen), "Fixture k1")).toBeVisible();
});

test("escape closes only the top", async ({ agent, screen }) => {
  await openStack(screen, "/?d=fixture:e1&d=fixture:e2&d=fixture:e3", "Fixture e3");
  await expect(dialogs(screen)).toHaveCount(3);
  await agent.act("Press the Escape key");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(heading(screen, top(screen), "Fixture e2")).toBeVisible();
});

test("back closes the top", async ({ agent, screen }) => {
  await openSettled(screen, "/");
  await navigateInApp(screen, "/?d=fixture:b1");
  await expect(dialogs(screen)).toHaveCount(1);
  await expect(row(screen, "Spec b1")).toBeVisible();
  await agent.act("Click the related item Spec b1 in the open dialog");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(heading(screen, top(screen), "Fixture b1-spec")).toBeVisible();
  await agent.act("Go back in the browser history");
  await expect(dialogs(screen)).toHaveCount(1);
  await expect(heading(screen, top(screen), "Fixture b1")).toBeVisible();
});

test("escape inside a menu", async ({ agent, screen }) => {
  await openStack(screen, "/?d=fixture:m1", "Fixture m1");
  await agent.act("Click the Menu button in the dialog to open its menu");
  await expect(screen.getByRole("menu")).toBeVisible();
  await agent.act("Press the Escape key");
  await expect(screen.getByRole("menu")).toHaveCount(0);
  await expect(dialogs(screen)).toHaveCount(1);
});

test("closing the top restores the one below", async ({ agent, screen }) => {
  await openStack(screen, "/?d=fixture:r1", "Fixture r1");
  const specRow = () => top(screen).getByText("Spec r1", { exact: false });
  await expect(specRow()).toBeVisible();
  await agent.act("Type {notes} into the Notes field", { params: { notes: "keep me" } });
  await expect(top(screen).getByLabel("Notes")).toHaveValue("keep me");
  await agent.act("Collapse the Spec group in the related panel by clicking its Spec heading");
  await expect(specRow()).toBeHidden();
  await scrollMainTo(screen, 400);
  const scrolled = await mainScroll(screen);
  expect(scrolled).toBeGreaterThan(0);
  await agent.act("Click the related item Origin r1 in the dialog");
  await expect(dialogs(screen)).toHaveCount(2);
  await expect(heading(screen, top(screen), "Fixture r1-origin")).toBeVisible();
  await agent.act("Press the Escape key");
  await expect(dialogs(screen)).toHaveCount(1);
  await expect(top(screen).getByLabel("Notes")).toHaveValue("keep me");
  await expect(specRow()).toBeHidden();
  await expect(top(screen).getByText("Origin r1", { exact: false })).toBeVisible();
  await expect.poll(() => mainScroll(screen)).toBe(scrolled);
});

test("dialog is named after its item", async ({ screen }) => {
  await screen.navigate("/?d=fixture:d9");
  await expect(screen.getByRole("dialog", "Fixture d9")).toBeVisible();
});
