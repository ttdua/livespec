import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Escape and Back close the top dialog / Escape closes only the top", async ({
  agent,
  screen,
}) => {
  await openPage(screen, "/?d=fixture:e1&d=fixture:e2&d=fixture:e3");
  await expect(screen.getByRole("dialog")).toHaveCount(3);
  await agent.act("Press the Escape key");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await expect(screen.getByRole("dialog").last()).toHaveAccessibleName("Fixture e2");
});

test("Escape and Back close the top dialog / Back closes the top", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:b1");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await agent.act("Click the related item Spec b1 in the open dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await agent.act("Go back in the browser history");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog").last()).toHaveAccessibleName("Fixture b1");
});

test("Escape and Back close the top dialog / Closing a deep-linked stack", async ({
  agent,
  screen,
}) => {
  await openPage(screen, "/?d=fixture:l7&d=fixture:l8");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await agent.act("Press the Escape key");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog").last()).toHaveAccessibleName("Fixture l7");
  await agent.act("Go back in the browser history");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await expect(screen).not.toHaveURL(/fixture:l8/);
});
