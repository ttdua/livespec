import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedProject } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = await seedProject(screen);
});

test("Project navigation / Default view is Changes", async ({ screen }) => {
  await openPage(screen, `/projects/${projectId}`);
  await expect(screen).toHaveURL(`/projects/${projectId}`);
  const views = screen.getByRole("navigation", "Project views").getByRole("link");
  await expect(views).toHaveText(["Shapings", "Changes", "Specs"]);
  await expect(screen.getByRole("link", "Changes")).toHaveAttribute("aria-current", "page");
});

test("Project navigation / Switching views", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}`);
  await expect(screen.getByRole("link", "Specs")).toBeVisible();
  await agent.act("Click the Specs link in the project navigation");
  await expect(screen).toHaveURL(`/projects/${projectId}/specs`);
  await expect(screen.getByRole("link", "Specs")).toHaveAttribute("aria-current", "page");
});

test("Project navigation / Unknown project", async ({ screen }) => {
  await openPage(screen, "/projects/prj-does-not-exist");
  await expect(screen).toHaveURL("/projects/prj-does-not-exist");
  await expect(screen.getByText("Project not found")).toBeVisible();
});
