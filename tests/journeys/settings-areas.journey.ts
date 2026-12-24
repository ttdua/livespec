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
  await expect(sections.getByRole("link")).toHaveText(["App", "Skills", "MCP servers"]);
  await expect(sections.getByRole("link", "App")).toHaveAttribute("aria-current", "page");
});

test("Settings areas / Open the project settings", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}`);
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link in the project header");
  await expect(screen).toHaveURL(`/projects/${projectId}/settings`);
  await expect(screen.getByRole("heading", "Workflow pack")).toBeVisible();
  await expect(screen.getByRole("heading", { level: 3 })).toHaveText([
    "Workflow pack",
    "Skills",
    "MCP servers",
    "Runtime tools",
    "Writable folders",
    "Maintenance",
  ]);
});
