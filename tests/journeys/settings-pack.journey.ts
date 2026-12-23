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

test("Workflow pack switch / Switch the pack", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/settings`);
  await expect(screen.getByLabel(/fixture-pack/)).toBeVisible();
  await agent.act("Choose the pack fixture-pack and click Switch pack");
  await expect(screen.getByLabel(/fixture-pack/)).toBeChecked();
  await openPage(screen, `/projects/${projectId}/settings`);
  await expect(screen.getByLabel(/fixture-pack/)).toBeChecked();
});

test("Workflow pack switch / Switch disabled while work is in progress", async ({ screen }) => {
  await openPage(screen, `/projects/${heldProjectId}/settings`);
  const pack = screen.getByRole("region", "Workflow pack");
  await expect(pack).toBeVisible();
  await expect(pack).toContainText("The pack cannot change while work is in progress.");
  await expect(pack).toContainText("Rate limit");
  await expect(screen.getByRole("button", "Switch pack")).toBeDisabled();
});
