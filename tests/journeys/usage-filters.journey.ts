import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedUsage } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

let projectId = "";
let changeId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  const seeded = await seedUsage(screen);
  const project = seeded.projects.find((p) => p.name === "acme/demo");
  const change = seeded.changes.find((c) => c.name === "fixture-c");
  if (project === undefined || change === undefined) throw new Error("seed scenario incomplete");
  projectId = project.id;
  changeId = change.id;
});

test("Usage filters / Filter by project", async ({ agent, screen }) => {
  await openPage(screen, "/usage");
  await expect(screen.getByRole("main")).toContainText(/Total cost\s*\$10.00/);
  await agent.act("Choose acme/demo in the Project selector");
  await expect(screen).toHaveURL(new RegExp(`project=${projectId}`));
  await expect(screen.getByRole("main")).toContainText(/Total cost\s*\$9.00/);
});

test("Usage filters / Filter by change", async ({ agent, screen }) => {
  await openPage(screen, `/usage?project=${projectId}`);
  await expect(screen.getByRole("main")).toContainText(/Total cost\s*\$9.00/);
  await agent.act("Choose fixture-c in the Change selector");
  await expect(screen).toHaveURL(new RegExp(`change=${changeId}`));
  await expect(screen.getByRole("main")).toContainText(/Total cost\s*\$3.00/);
});

test("Usage filters / Clear the project filter", async ({ agent, screen }) => {
  await openPage(screen, `/usage?project=${projectId}`);
  await expect(screen.getByRole("main")).toContainText(/Total cost\s*\$9.00/);
  await agent.act("Choose All projects in the Project selector");
  await expect(screen).not.toHaveURL(/project=/);
  await expect(screen.getByRole("main")).toContainText(/Total cost\s*\$10.00/);
});
