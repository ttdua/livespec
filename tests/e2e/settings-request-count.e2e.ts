import { expect, test, type Page } from "@playwright/test";
import {
  resetFixture,
  seedFailedEffect,
  seedSettings,
  settingsCalls,
  whenHydrated,
} from "./support/fixture.ts";
import { measureRequests } from "./support/request-count.ts";
import { quietFor } from "./support/quiet.ts";

const QUIET_MS = 1500;

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

test("Library page requests do not grow with rows", async ({ browser, page }) => {
  const measure = async (tab: "skills" | "mcp", rows: 1 | 20) => {
    await resetFixture(page);
    await seedSettings(page, { rows });
    const rowLocator = (p: Page) =>
      tab === "skills"
        ? p.getByRole("cell", { name: /^row-skill-\d+$/ })
        : p.locator('li[aria-label^="row-server-"]');
    return measureRequests(browser, page, {
      path: `/settings?tab=${tab}`,
      ready: async (p) => {
        await whenHydrated(p);
        await expect(rowLocator(p)).toHaveCount(rows);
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

test("Failed effects reads do not grow with rows", async ({ browser, page }) => {
  const measure = async (rows: 1 | 20) => {
    await resetFixture(page);
    for (let n = 1; n <= rows; n += 1) {
      await seedFailedEffect(page, { key: `fixture:${n}`, lastError: "forge unavailable" });
    }
    return measureRequests(browser, page, {
      path: "/settings?tab=app",
      ready: async (p) => {
        await whenHydrated(p);
        await expect(p.getByRole("button", { name: "Retry" })).toHaveCount(rows);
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

test("Project settings requests do not grow with rows", async ({ browser, page }) => {
  const measure = async (rows: 1 | 20) => {
    await resetFixture(page);
    const seeded = await seedSettings(page, { rows });
    return measureRequests(browser, page, {
      path: `/projects/${seeded.projectId}/settings`,
      ready: async (p) => {
        await whenHydrated(p);
        await expect(p.locator('li[aria-label^="row-skill-"]')).toHaveCount(rows);
        await expect(p.locator('li[aria-label^="row-server-"]')).toHaveCount(rows);
        await expect(p.locator('li[aria-label="tool row_tool_01"]')).toHaveCount(1);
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

/** Remote requests `act` causes, once `shown` holds and no further request has come for a while. */
async function remoteRequestsOf(
  page: Page,
  act: () => Promise<void>,
  shown: () => Promise<void>,
): Promise<number> {
  const urls: string[] = [];
  const onRequest = (r: { url(): string }) => {
    if (r.url().includes("/_app/remote/")) urls.push(r.url());
  };
  page.on("request", onRequest);
  try {
    await act();
    await shown();
    await quietFor(page, QUIET_MS, "no remote request after the action shows its result");
    return urls.length;
  } finally {
    page.off("request", onRequest);
  }
}

test("An edit refreshes in the same request", async ({ page }) => {
  const seeded = await seedSettings(page, { variant: "skill-changed" });

  await page.goto(`/projects/${seeded.projectId}/settings`);
  await whenHydrated(page);
  const row = page.locator('li[aria-label="fixture-a"]');
  await expect(row.getByText("Enabled", { exact: true }).first()).toBeVisible();
  const disable = await remoteRequestsOf(
    page,
    async () => {
      await row.getByRole("checkbox", { name: "Enabled" }).uncheck();
      await row.getByRole("button", { name: /^Save/ }).click();
    },
    async () => {
      await expect(row.getByText("Disabled", { exact: true })).toBeVisible();
    },
  );
  expect(disable, "disable a skill").toBe(1);

  await page.goto("/settings?tab=skills");
  await whenHydrated(page);
  const update = await remoteRequestsOf(
    page,
    () => page.getByRole("button", { name: "Update" }).click(),
    async () => {
      await expect(page.getByText("Updated: fixture-a")).toBeVisible();
    },
  );
  expect(update, "update a source").toBe(1);

  await page.goto("/settings?tab=mcp");
  await whenHydrated(page);
  const server = page.locator('li[aria-label="docs"]');
  const check = await remoteRequestsOf(
    page,
    () => server.getByRole("button", { name: /^Check/ }).click(),
    async () => {
      await expect(server.getByLabel("Last check").getByText("ok", { exact: true })).toBeVisible();
    },
  );
  expect(check, "check a server").toBe(1);

  await page.goto("/settings?tab=app");
  await whenHydrated(page);
  const config = page.locator("form", { has: page.getByLabel("Telemetry DSN") });
  const save = await remoteRequestsOf(
    page,
    async () => {
      await config.getByLabel("Environment").fill("e2e-edit");
      await config.getByRole("button", { name: "Save" }).click();
    },
    async () => {
      await expect(page.getByText("Saved. Restart livespec to apply.")).toBeVisible();
      await expect(config.getByLabel("Environment")).toHaveValue("e2e-edit");
    },
  );
  expect(save, "save the config form").toBe(1);
});
