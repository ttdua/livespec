import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSettings } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let projectId = "";
let otherProjectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

describe("default fixture", () => {
  beforeEach(async ({ screen }) => {
    ({ projectId, heldProjectId: otherProjectId } = await seedSettings(screen, "skills-imported"));
  });

  test("Project skill state / Disable a skill for a project", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "fixture-a");
    await expect(row).toContainText("Enabled");
    await agent.act("Uncheck Enabled for the skill fixture-a and click Save fixture-a");
    await expect(row).toContainText("Disabled");
    await openPage(screen, `/projects/${projectId}/settings`);
    await expect(screen.getByRole("listitem", "fixture-a")).toContainText("Disabled");
    await expect(screen.getByRole("listitem", "fixture-b")).toContainText("Enabled");
    await openPage(screen, `/projects/${otherProjectId}/settings`);
    await expect(screen.getByRole("listitem", "fixture-a")).toContainText("Enabled");
  });

  test("Project skill state / Limit a skill to roles", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "fixture-a");
    await expect(row).toContainText("All roles");
    await agent.act("Check the role main for the skill fixture-a and click Save fixture-a");
    await expect(row).toContainText("main");
    await expect(row).toContainText("All phases");
    await expect(row).not.toContainText("All roles");
  });

  test("Project MCP opt-in / Opt in with a role limit", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "docs");
    await expect(row).toContainText("Off");
    await agent.act(
      "For the MCP server docs check On and the roles main and reviewer, then click Save docs",
    );
    await expect(row).toContainText("On");
    await expect(row).toContainText("main, reviewer");
    await expect(row).toContainText("All phases");
    await openPage(screen, `/projects/${projectId}/settings`);
    await expect(screen.getByRole("listitem", "docs")).toContainText("On");
  });

  test("Project MCP opt-in / Opt out", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "docs");
    await agent.act("For the MCP server docs check On and click Save docs");
    await expect(row).toContainText("On");
    await agent.act("For the MCP server docs uncheck On and click Save docs");
    await expect(row).toContainText("Off");
  });

  test("Runtime deny list / Deny a tool for a role", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "tool web_search");
    await expect(row).toContainText("Allowed");
    await agent.act("For the tool web_search choose the role reviewer and click Deny web_search");
    await expect(row).toContainText("reviewer");
    await expect(row).not.toContainText("Allowed");
    await openPage(screen, `/projects/${projectId}/settings`);
    await expect(screen.getByRole("listitem", "tool web_search")).toContainText("reviewer");
  });

  test("Runtime deny list / Flagged server is only a hint", async ({ screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "server github");
    await expect(row).toContainText("Can write to the forge or push. Review before allowing.");
    await expect(row).toContainText("Allowed");
  });

  test("Runtime deny list / Remove a denial", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "server github");
    await agent.act("For the server github keep All roles and click Deny github");
    await expect(row).not.toContainText("Allowed");
    await agent.act("Click Remove denial github");
    await expect(row).toContainText("Allowed");
  });

  test("Project maintenance / Init specs not available yet", async ({ screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    await expect(screen.getByRole("button", "Init specs")).toBeDisabled();
    await expect(screen.getByText("Spec init is not available yet.")).toBeVisible();
  });
});

describe("spec init available", () => {
  beforeEach(async ({ screen }) => {
    projectId = (await seedSettings(screen, "spec-init-available")).projectId;
  });

  test("Project maintenance / Init specs starts a change", async ({ agent, screen }) => {
    await openPage(screen, `/projects/${projectId}/settings`);
    await expect(screen.getByRole("button", "Init specs")).toBeEnabled();
    await agent.act("Click Init specs");
    await expect(screen.getByRole("status")).toHaveText("Started spec-init-fixture");
  });
});
