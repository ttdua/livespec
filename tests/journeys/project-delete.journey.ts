import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSettings } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let projectId = "";
let heldProjectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  ({ projectId, heldProjectId } = await seedSettings(screen));
});

test("Delete project action / Confirmation names the repository", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/settings`);
  await agent.act("In the Maintenance section click Delete project");
  await expect(screen.getByRole("alert")).toHaveText(
    "Delete acme/settings-a? The clone folder /home/u/ls_projects/acme/settings-a stays on disk.",
  );
});

test("Delete project action / Cancel keeps the project", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/settings`);
  await agent.act("Click Delete project");
  await expect(screen.getByRole("alert")).toBeVisible();
  await agent.act("Click Cancel");
  await expect(screen.getByRole("alert")).toHaveCount(0);
  await expect(screen).toHaveURL(`/projects/${projectId}/settings`);
  await openPage(screen, "/");
  await expect(screen.getByText("github.com/acme/settings-a")).toBeVisible();
});

test("Deleting a project / Deleted project leaves the list", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/settings`);
  await agent.act("Click Delete project, then click Confirm delete");
  await expect(screen).toHaveURL("/");
  await expect(screen.getByText("github.com/acme/settings-held")).toBeVisible();
  await expect(screen.getByText("github.com/acme/settings-a")).toHaveCount(0);
});

test("Work in progress blocks the delete / Held project cannot be deleted", async ({ screen }) => {
  await openPage(screen, `/projects/${heldProjectId}/settings`);
  await expect(screen.getByRole("button", "Delete project")).toBeDisabled();
  const maintenance = screen.getByRole("region", "Maintenance");
  await expect(maintenance).toBeVisible();
  await expect(maintenance).toContainText(
    "The project cannot be deleted while work is in progress.",
  );
  await expect(maintenance).toContainText("change: Rate limit");
});
