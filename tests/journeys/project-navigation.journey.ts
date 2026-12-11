import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedProject } from "./support/seed.ts";

let projectId = "";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
  projectId = await seedProject(browser);
});

test("Project navigation / Default view is Changes", async ({ app, screen, browser }) => {
  await app.open(`/projects/${projectId}`);
  await expect(browser).toHaveURL(`/projects/${projectId}`);
  const views = screen.getByRole("navigation", "Project views").getByRole("link");
  await expect(views).toHaveText(["Shapings", "Changes", "Specs"]);
  await expect(screen.getByRole("link", "Changes")).toHaveAttribute("aria-current", "page");
});

test("Project navigation / Switching views", async ({ app, agent, screen, browser }) => {
  await app.open(`/projects/${projectId}`);
  await expect(screen.getByRole("link", "Specs")).toBeVisible();
  await agent.act("Click the Specs link in the project navigation");
  await expect(browser).toHaveURL(`/projects/${projectId}/specs`);
  await expect(screen.getByRole("link", "Specs")).toHaveAttribute("aria-current", "page");
});

test("Project navigation / Unknown project", async ({ app, screen, browser }) => {
  await app.open("/projects/prj-does-not-exist");
  await expect(browser).toHaveURL("/projects/prj-does-not-exist");
  await expect(screen.getByText("Project not found")).toBeVisible();
});
