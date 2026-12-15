import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedProject, seedWaitingRequest } from "./support/seed.ts";

let projectId = "";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
  projectId = await seedProject(browser);
  await seedWaitingRequest(browser, {
    projectId,
    requestId: "r-a",
    ask: "Which port should the limiter use?",
    whyNow: "The limiter needs an address",
  });
});

test("Notification links / Opening a notification link opens the request dialog", async ({
  app,
  agent,
  screen,
}) => {
  await app.open(`/projects/${projectId}?d=request:r-a`);
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog")).toContainText("request");
  await expect(screen.getByRole("dialog")).toContainText("r-a");
  await agent.act("Close the open dialog with its close control");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await expect(screen.getByRole("heading", "acme/demo")).toBeVisible();
});

test("Notification permission control / Blocked by the browser", async ({ app, agent, screen }) => {
  await app.open("/");
  await expect(screen.getByText("Notifications blocked by the browser")).toHaveCount(0);
  await agent.act("Click the project github.com/acme/demo in the project list");
  await expect(screen.getByText("Notifications blocked by the browser")).toBeVisible();
  await expect(screen.getByRole("button", "Turn on notifications")).toHaveCount(0);
});

describe("two waiting requests", () => {
  beforeEach(async ({ browser }) => {
    await seedWaitingRequest(browser, {
      projectId,
      requestId: "r-b",
      ask: "Approve the plan?",
      whyNow: "All units are green",
    });
  });

  test("Tab title badge / Title carries the waiting count", async ({ app, agent, browser }) => {
    await app.open("/");
    await expect(browser).not.toHaveTitle(/^\(2\) /);
    await agent.act("Click the project github.com/acme/demo in the project list");
    await expect(browser).toHaveTitle(/^\(2\) /);
  });
});

test("Tab title badge / Page title is kept", async ({ app, agent, browser }) => {
  await app.open(`/projects/${projectId}`);
  await expect(browser).not.toHaveTitle("(1) Project settings");
  await agent.act("Click the Settings link in the project header");
  await expect(browser).toHaveTitle("(1) Project settings");
});
