import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedUsage } from "./support/seed.ts";

let projectId = "";
let changeId = "";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
  const seeded = await seedUsage(browser);
  const project = seeded.projects.find((p) => p.name === "acme/demo");
  const change = seeded.changes.find((c) => c.name === "fixture-c");
  if (project === undefined || change === undefined) throw new Error("seed scenario incomplete");
  projectId = project.id;
  changeId = change.id;
});

const total = (amount: string) => (screen: Parameters<Parameters<typeof test>[1]>[0]["screen"]) =>
  screen.getByRole("definition").filter({ hasText: amount }).first();

test("Usage filters / Filter by project", async ({ app, agent, screen, browser }) => {
  await app.open("/usage");
  await expect(total("$10.00")(screen)).toBeVisible();
  await agent.act("Choose acme/demo in the Project selector");
  await expect(browser).toHaveURL(new RegExp(`project=${projectId}`));
  await expect(total("$9.00")(screen)).toBeVisible();
});

test("Usage filters / Filter by change", async ({ app, agent, screen, browser }) => {
  await app.open(`/usage?project=${projectId}`);
  await expect(total("$9.00")(screen)).toBeVisible();
  await agent.act("Choose fixture-c in the Change selector");
  await expect(browser).toHaveURL(new RegExp(`change=${changeId}`));
  await expect(total("$3.00")(screen)).toBeVisible();
});

test("Usage filters / Clear the project filter", async ({ app, agent, screen, browser }) => {
  await app.open(`/usage?project=${projectId}`);
  await expect(total("$9.00")(screen)).toBeVisible();
  await agent.act("Choose All projects in the Project selector");
  await expect(browser).not.toHaveURL(/project=/);
  await expect(total("$10.00")(screen)).toBeVisible();
});
