import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSettings } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = (await seedSettings(screen)).projectId;
});

test("Settings areas / Open the app settings", async ({ agent, screen }) => {
  await openPage(screen, "/");
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link");
  await expect(screen).toHaveURL("/settings");
  const sections = screen.getByRole("navigation", "Settings sections");
  await expect(sections.getByRole("link")).toHaveText([
    "App",
    "Pools",
    "Deciders",
    "Skills",
    "MCP servers",
  ]);
  await expect(sections.getByRole("link", "App")).toHaveAttribute("aria-current", "page");
});

test("Settings areas / Switch the settings page", async ({ agent, screen }) => {
  await openPage(screen, "/settings");
  const sections = screen.getByRole("navigation", "Settings sections");
  await expect(sections.getByRole("link", "Skills")).toBeVisible();
  await agent.act("Click Skills in the settings navigation");
  await expect(screen).toHaveURL("/settings/skills");
  await expect(sections.getByRole("link", "Skills")).toHaveAttribute("aria-current", "page");
  // Opening the page's own URL again simulates the reload.
  await openPage(screen, "/settings/skills");
  await expect(screen).toHaveURL("/settings/skills");
  await expect(sections.getByRole("link", "Skills")).toHaveAttribute("aria-current", "page");
  await expect(screen.getByRole("heading", "Sources")).toBeVisible();
});

test("Settings areas / Open the project settings", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}`);
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link in the project header");
  await expect(screen).toHaveURL(`/projects/${projectId}/settings`);
  await expect(screen.getByRole("heading", "Workflow pack")).toBeVisible();
  await expect(screen.getByRole("heading", { level: 3 })).toHaveText([
    "Workflow pack",
    "Models",
    "Skills",
    "MCP servers",
    "Runtime tools",
    "Writable folders",
    "Maintenance",
  ]);
});
