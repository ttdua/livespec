import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedProject, seedWaitingRequest } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = await seedProject(screen);
  await seedWaitingRequest(screen, {
    projectId,
    requestId: "r-a",
    ask: "Which port should the limiter use?",
    whyNow: "The limiter needs an address",
  });
});

test("Notification links / Opening a notification link opens the request dialog", async ({
  agent,
  screen,
}) => {
  await openPage(screen, `/projects/${projectId}?d=request:r-a`);
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await expect(screen.getByRole("dialog")).toContainText("request");
  await expect(screen.getByRole("dialog")).toContainText("r-a");
  await agent.act("Close the open dialog with its close control");
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await expect(screen.getByRole("heading", "acme/demo")).toBeVisible();
});

test("Notification permission control / Blocked by the browser", async ({ agent, screen }) => {
  await openPage(screen, "/");
  await expect(screen.getByText("Notifications blocked by the browser")).toHaveCount(0);
  await agent.act("Click the project github.com/acme/demo in the project list");
  await expect(screen.getByText("Notifications blocked by the browser")).toBeVisible();
  await expect(screen.getByRole("button", "Turn on notifications")).toHaveCount(0);
});

describe("two waiting requests", () => {
  beforeEach(async ({ screen }) => {
    await seedWaitingRequest(screen, {
      projectId,
      requestId: "r-b",
      ask: "Approve the plan?",
      whyNow: "All units are green",
    });
  });

  test("Tab title badge / Title carries the waiting count", async ({ agent, screen }) => {
    await openPage(screen, "/");
    await expect(screen).not.toHaveTitle(/^\(2\) /);
    await agent.act("Click the project github.com/acme/demo in the project list");
    await expect(screen).toHaveTitle(/^\(2\) /);
  });
});

test("Tab title badge / Page title is kept", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}`);
  await expect(screen).not.toHaveTitle("(1) Project settings");
  await agent.act("Click the Settings link in the project header");
  await expect(screen).toHaveTitle("(1) Project settings");
});
