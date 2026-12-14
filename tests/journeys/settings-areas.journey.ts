import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSettings } from "./support/seed.ts";

let projectId = "";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
  projectId = (await seedSettings(browser)).projectId;
});

test("Settings areas / Open the app settings", async ({ app, agent, screen, browser }) => {
  await app.open("/");
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link");
  await expect(browser).toHaveURL("/settings");
  const sections = screen.getByRole("navigation", "Settings sections");
  await expect(sections.getByRole("link")).toHaveText(["App", "Skills", "MCP servers"]);
  await expect(sections.getByRole("link", "App")).toHaveAttribute("aria-current", "page");
});

test("Settings areas / Open the project settings", async ({ app, agent, screen, browser }) => {
  await app.open(`/projects/${projectId}`);
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link in the project header");
  await expect(browser).toHaveURL(`/projects/${projectId}/settings`);
  await expect(screen.getByRole("heading", "Workflow pack")).toBeVisible();
  await expect(screen.getByRole("heading", { level: 3 })).toHaveText([
    "Workflow pack",
    "Skills",
    "MCP servers",
    "Runtime tools",
    "Maintenance",
  ]);
});
