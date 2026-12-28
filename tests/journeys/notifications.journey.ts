import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedProject, seedWaitingRequest } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = await seedProject(screen);
  await seedWaitingRequest(screen, {
    projectId,
    requestId: "r-a",
  });
});

describe("two waiting requests", () => {
  beforeEach(async ({ screen }) => {
    await seedWaitingRequest(screen, {
      projectId,
      requestId: "r-b",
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
