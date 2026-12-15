import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSettings } from "./support/seed.ts";

let projectId = "";
let otherProjectId = "";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

describe("default fixture", () => {
  beforeEach(async ({ browser }) => {
    ({ projectId, heldProjectId: otherProjectId } = await seedSettings(browser, "skills-imported"));
  });

  test("Project skill state / Disable a skill for a project", async ({ app, agent, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "fixture-a");
    await expect(row).toContainText("Enabled");
    await agent.act("Uncheck Enabled for the skill fixture-a and click Save fixture-a");
    await expect(row).toContainText("Disabled");
    await app.open(`/projects/${projectId}/settings`);
    await expect(screen.getByRole("listitem", "fixture-a")).toContainText("Disabled");
    await expect(screen.getByRole("listitem", "fixture-b")).toContainText("Enabled");
    await app.open(`/projects/${otherProjectId}/settings`);
    await expect(screen.getByRole("listitem", "fixture-a")).toContainText("Enabled");
  });

  test("Project skill state / Limit a skill to roles", async ({ app, agent, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "fixture-a");
    await expect(row).toContainText("All roles");
    await agent.act("Check the role main for the skill fixture-a and click Save fixture-a");
    await expect(row).toContainText("main");
    await expect(row).toContainText("All phases");
    await expect(row).not.toContainText("All roles");
  });

  test("Project MCP opt-in / Opt in with a role limit", async ({ app, agent, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "docs");
    await expect(row).toContainText("Off");
    await agent.act(
      "For the MCP server docs check On and the roles main and reviewer, then click Save docs",
    );
    await expect(row).toContainText("On");
    await expect(row).toContainText("main, reviewer");
    await expect(row).toContainText("All phases");
    await app.open(`/projects/${projectId}/settings`);
    await expect(screen.getByRole("listitem", "docs")).toContainText("On");
  });

  test("Project MCP opt-in / Opt out", async ({ app, agent, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "docs");
    await agent.act("For the MCP server docs check On and click Save docs");
    await expect(row).toContainText("On");
    await agent.act("For the MCP server docs uncheck On and click Save docs");
    await expect(row).toContainText("Off");
  });

  test("Runtime deny list / Deny a tool for a role", async ({ app, agent, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "tool web_search");
    await expect(row).toContainText("Allowed");
    await agent.act("For the tool web_search choose the role reviewer and click Deny web_search");
    await expect(row).toContainText("reviewer");
    await expect(row).not.toContainText("Allowed");
    await app.open(`/projects/${projectId}/settings`);
    await expect(screen.getByRole("listitem", "tool web_search")).toContainText("reviewer");
  });

  test("Runtime deny list / Flagged server is only a hint", async ({ app, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "server github");
    await expect(row).toContainText("Can write to the forge or push. Review before allowing.");
    await expect(row).toContainText("Allowed");
  });

  test("Runtime deny list / Remove a denial", async ({ app, agent, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    const row = screen.getByRole("listitem", "server github");
    await agent.act("For the server github keep All roles and click Deny github");
    await expect(row).not.toContainText("Allowed");
    await agent.act("Click Remove denial github");
    await expect(row).toContainText("Allowed");
  });

  test("Project maintenance / Init specs not available yet", async ({ app, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    await expect(screen.getByRole("button", "Init specs")).toBeDisabled();
    await expect(screen.getByText("Spec init is not available yet.")).toBeVisible();
  });
});

describe("spec init available", () => {
  beforeEach(async ({ browser }) => {
    projectId = (await seedSettings(browser, "spec-init-available")).projectId;
  });

  test("Project maintenance / Init specs starts a change", async ({ app, agent, screen }) => {
    await app.open(`/projects/${projectId}/settings`);
    await expect(screen.getByRole("button", "Init specs")).toBeEnabled();
    await agent.act("Click Init specs");
    await expect(screen.getByRole("status")).toHaveText("Started spec-init-fixture");
  });
});
