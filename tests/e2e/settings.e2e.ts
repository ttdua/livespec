import { expect, test, type BrowserContext, type Response } from "@playwright/test";
import { resetFixture, seedSettings, whenHydrated } from "./support/fixture.ts";

const CONFLICT = "Settings changed since they were loaded. Reload and try again.";
const FIXTURE_DSN_KEY = "fixture-key";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

test("Unknown project settings", async ({ page }) => {
  const response = await page.goto("/projects/prj-does-not-exist/settings");
  expect(response?.status()).toBe(404);
  await expect(page.getByText("Project not found")).toBeVisible();
});

test("The DSN never reaches the browser", async ({ page }) => {
  await seedSettings(page, { variant: "dsn-stored" });
  const bodies: string[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response: Response) => {
    const type = response.headers()["content-type"] ?? "";
    const own =
      response.url().includes("/_app/remote/") || response.request().isNavigationRequest();
    if (!own || type.includes("event-stream")) return;
    pending.push(
      response.text().then(
        (text) => void bodies.push(text),
        () => undefined,
      ),
    );
  });

  await page.goto("/settings?tab=app");
  await whenHydrated(page);
  const config = page.locator("form", { has: page.getByLabel("Telemetry DSN") });
  await expect(config.getByText("Set", { exact: true })).toBeVisible();
  await config.getByLabel("Environment").fill("dsn-check");
  await config.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Restart livespec to apply.")).toBeVisible();
  await page.reload();
  await whenHydrated(page);
  await expect(config.getByText("Set", { exact: true })).toBeVisible();

  await Promise.all(pending);
  expect(bodies.length).toBeGreaterThan(2);
  for (const body of bodies) expect(body).not.toContain(FIXTURE_DSN_KEY);
  await expect(config.getByLabel("Telemetry DSN")).toHaveValue("");
});

/** Two pages in separate contexts, both on the App tab. */
async function twoTabs(browser: import("@playwright/test").Browser) {
  const contexts: BrowserContext[] = [];
  const open = async () => {
    const context = await browser.newContext({ baseURL: "http://127.0.0.1:4399" });
    contexts.push(context);
    const page = await context.newPage();
    await page.goto("/settings?tab=app");
    await whenHydrated(page);
    await expect(page.getByLabel("Total sessions")).toBeVisible();
    return page;
  };
  const a = await open();
  const b = await open();
  return { a, b, close: () => Promise.all(contexts.map((c) => c.close())) };
}

test("Change from another tab shows live", async ({ browser }) => {
  const tabs = await twoTabs(browser);
  try {
    const { a, b } = tabs;
    const before = await b.getByLabel("Total sessions").inputValue();
    expect(before).not.toBe("10");
    await a.getByLabel("Total sessions").fill("10");
    await a.getByRole("button", { name: "Save" }).last().click();
    await expect(a.getByLabel("Total sessions")).toHaveValue("10");
    await expect(b.getByLabel("Total sessions")).toHaveValue("10");
  } finally {
    await tabs.close();
  }
});

test("Stale app settings save is refused", async ({ browser }) => {
  const tabs = await twoTabs(browser);
  try {
    const { a, b } = tabs;
    await a.getByLabel("Total sessions").fill("10");
    await a.getByRole("button", { name: "Save" }).last().click();
    await expect(a.getByLabel("Total sessions")).toHaveValue("10");
    // B learns of the change live, yet its form still holds the version it was loaded at.
    await expect(b.getByLabel("Total sessions")).toHaveValue("10");

    await b.getByLabel("Total sessions").fill("11");
    await b.getByRole("button", { name: "Save" }).last().click();
    await expect(b.getByText(CONFLICT)).toBeVisible();

    await b.reload();
    await whenHydrated(b);
    await expect(b.getByLabel("Total sessions")).toHaveValue("10");
  } finally {
    await tabs.close();
  }
});
