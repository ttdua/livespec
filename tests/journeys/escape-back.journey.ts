import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture } from "./support/seed.ts";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

test("Escape and Back close the top dialog / Escape closes only the top", async ({
  app,
  agent,
  screen,
}) => {
  await app.open("/?d=fixture:e1&d=fixture:e2&d=fixture:e3");
  await expect(screen.getByRole("dialog")).toHaveCount(3);
  await agent.act("Press the Escape key");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await expect(screen.getByRole("dialog").last()).toHaveAccessibleName("Fixture e2");
});

test("Escape and Back close the top dialog / Back closes the top", async ({
  app,
  agent,
  screen,
}) => {
  await app.open("/?d=fixture:b1");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await agent.act("Click the related item Spec b1 in the open dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await agent.act("Go back in the browser history");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog").last()).toHaveAccessibleName("Fixture b1");
});

test("Escape and Back close the top dialog / Closing a deep-linked stack", async ({
  app,
  agent,
  screen,
  browser,
}) => {
  await app.open("/?d=fixture:l7&d=fixture:l8");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await agent.act("Press the Escape key");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog").last()).toHaveAccessibleName("Fixture l7");
  await agent.act("Go back in the browser history");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await expect(browser).not.toHaveURL(/fixture:l8/);
});
