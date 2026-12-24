import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenHydrated, whenLoaded } from "../../e2e/pending.ts";
import { openLoaded } from "./support/loaded-screen.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { seedFailedEffect, seedSettings, settingsCalls } from "./support/settings-seed.ts";
import { measureRequests } from "./support/tracking.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

test("Library page requests do not grow with rows", async ({ launch, screen }) => {
  const measure = async (tab: "skills" | "mcp", rows: 1 | 20) => {
    await resetFixture(screen);
    await seedSettings(screen, { rows });
    const rowLocator = (page: WebScreen) =>
      tab === "skills"
        ? page.getByRole("cell", /^row-skill-\d+$/)
        : page.locator('li[aria-label^="row-server-"]');
    return measureRequests(launch, screen, {
      path: `/settings?tab=${tab}`,
      ready: async (page) => {
        await whenHydrated(page);
        await expect(rowLocator(page)).toHaveCount(rows);
      },
      serviceCalls: settingsCalls,
    });
  };
  for (const tab of ["skills", "mcp"] as const) {
    const one = await measure(tab, 1);
    const twenty = await measure(tab, 20);
    expect(one.requests, tab).toBeGreaterThan(0);
    expect(one.serviceCalls, tab).toBeGreaterThan(0);
    expect(twenty, tab).toEqual(one);
  }
});

test("Failed effects reads do not grow with rows", async ({ launch, screen }) => {
  const measure = async (rows: 1 | 20) => {
    await resetFixture(screen);
    for (let n = 1; n <= rows; n += 1) {
      await seedFailedEffect(screen, { key: `fixture:${n}`, lastError: "forge unavailable" });
    }
    return measureRequests(launch, screen, {
      path: "/settings?tab=app",
      ready: async (page) => {
        await whenHydrated(page);
        await expect(page.getByRole("button", "Retry")).toHaveCount(rows);
      },
      serviceCalls: settingsCalls,
    });
  };
  const one = await measure(1);
  const twenty = await measure(20);
  expect(one.requests).toBeGreaterThan(0);
  expect(one.serviceCalls).toBeGreaterThan(0);
  expect(twenty).toEqual(one);
});

test("Project settings requests do not grow with rows", async ({ launch, screen }) => {
  const measure = async (rows: 1 | 20) => {
    await resetFixture(screen);
    const seeded = await seedSettings(screen, { rows });
    return measureRequests(launch, screen, {
      path: `/projects/${seeded.projectId}/settings`,
      ready: async (page) => {
        await whenHydrated(page);
        await expect(page.locator('li[aria-label^="row-skill-"]')).toHaveCount(rows);
        await expect(page.locator('li[aria-label^="row-server-"]')).toHaveCount(rows);
        await expect(page.locator('li[aria-label="tool row_tool_01"]')).toHaveCount(1);
      },
      serviceCalls: settingsCalls,
    });
  };
  const one = await measure(1);
  const twenty = await measure(20);
  expect(one.requests).toBeGreaterThan(0);
  expect(one.serviceCalls).toBeGreaterThan(0);
  expect(twenty).toEqual(one);
});

test("An edit refreshes in the same request", async ({ agent, context, screen }) => {
  const seeded = await seedSettings(screen, { variant: "skill-changed" });

  const project = await openLoaded(context, screen, `/projects/${seeded.projectId}/settings`, [
    "waitingForYou",
  ]);
  await whenLoaded(screen);
  const row = screen.locator('li[aria-label="fixture-a"]');
  await expect(row.getByText("Enabled", { exact: true }).first()).toBeVisible();
  const disable = await project.remoteRequestsOf(
    () => agent.act("Uncheck Enabled for the fixture-a skill, then click that skill's Save button"),
    async () => {
      await expect(row.getByText("Disabled", { exact: true })).toBeVisible();
    },
  );
  expect(disable, "disable a skill").toEqual(["setProjectSkill"]);

  const skills = await openLoaded(context, screen, "/settings?tab=skills", ["getSkillLibrary"]);
  await whenLoaded(screen);
  await expect(screen.getByRole("button", "Update")).toBeVisible();
  const update = await skills.remoteRequestsOf(
    () => agent.act("Click the Update button"),
    async () => {
      await expect(screen.getByText("Updated: fixture-a")).toBeVisible();
    },
  );
  expect(update, "update a source").toEqual(["updateSkillSource"]);

  const mcp = await openLoaded(context, screen, "/settings?tab=mcp", ["getMcpLibrary"]);
  await whenLoaded(screen);
  const server = screen.locator('li[aria-label="docs"]');
  await expect(server.getByRole("button", /^Check/)).toBeVisible();
  const check = await mcp.remoteRequestsOf(
    () => agent.act("Click the Check button of the docs server"),
    async () => {
      await expect(server.getByLabel("Last check").getByText("ok", { exact: true })).toBeVisible();
    },
  );
  expect(check, "check a server").toEqual(["checkMcpServer"]);

  const app = await openLoaded(context, screen, "/settings?tab=app", ["getAppSettingsVersion"]);
  await whenLoaded(screen);
  const config = screen.locator("form").filter({ has: screen.getByLabel("Telemetry DSN") });
  await expect(config.getByLabel("Environment")).toBeVisible();
  const save = await app.remoteRequestsOf(
    () =>
      agent.act(
        "Set the Environment field to {environment} and click the Save button of the Configuration form",
        { params: { environment: "e2e-edit" } },
      ),
    async () => {
      await expect(screen.getByText("Saved. Restart livespec to apply.")).toBeVisible();
      await expect(config.getByLabel("Environment")).toHaveValue("e2e-edit");
    },
  );
  expect(save, "save the config form").toEqual(["saveAppConfig"]);
});
