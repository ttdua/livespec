import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture } from "./support/seed.ts";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

test("Dialog stack / Related item stacks on top", async ({ app, agent, screen }) => {
  await app.open("/?d=fixture:s1");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await agent.act("Click the related item Spec s1 in the open dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await expect(
    screen.getByRole("dialog").last().getByRole("heading", "Fixture s1-spec").first(),
  ).toBeVisible();
  await expect(
    screen.getByRole("dialog").first().getByRole("heading", "Fixture s1").first(),
  ).toBeVisible();
});

test("Dialog stack / Lower dialogs are inert", async ({ app, agent, screen }) => {
  await app.open("/?d=fixture:i1&d=fixture:i2");
  const lower = screen.getByRole("dialog").first();
  const top = screen.getByRole("dialog").last();
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await expect(lower).toHaveAttribute("inert", "");
  await expect(top).not.toHaveAttribute("inert", "");
  await agent.act("Press Tab and Shift+Tab inside the top dialog, then press Escape");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(lower.getByRole("heading", "Fixture i1").first()).toBeVisible();
});

test("Breadcrumb / Crumbs list the stack", async ({ app, screen }) => {
  await app.open("/?d=fixture:q2&d=fixture:u3&d=fixture:c12");
  await expect(screen.getByRole("dialog")).toHaveCount(3);
  await expect(screen.getByRole("dialog").last().getByRole("navigation", "breadcrumb")).toHaveText(
    /Fixture q2\s*›\s*Fixture u3\s*›\s*Fixture c12/,
  );
});

test("Breadcrumb / Crumb returns to a dialog", async ({ app, agent, screen }) => {
  await app.open("/?d=fixture:k1&d=fixture:k2&d=fixture:k3");
  await expect(screen.getByRole("dialog")).toHaveCount(3);
  await agent.act("Click the first crumb Fixture k1 in the breadcrumb");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(
    screen.getByRole("dialog").last().getByRole("heading", "Fixture k1").first(),
  ).toBeVisible();
});
