import { expect, test, type BrowserContext, type Page, type Response } from "@playwright/test";
import { untilQuiet } from "./support/request-count.ts";
import { resetFixture, seedSettings, whenHydrated } from "./support/fixture.ts";
import { openLoaded } from "./support/loaded-page.ts";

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
  const unreadable: string[] = [];
  const pending: Promise<void>[] = [];
  let seen = 0;
  page.on("response", (response: Response) => {
    const type = response.headers()["content-type"] ?? "";
    const own =
      response.url().includes("/_app/remote/") || response.request().isNavigationRequest();
    if (!own || type.includes("event-stream")) return;
    seen += 1;
    pending.push(
      response.text().then(
        (text) => void bodies.push(text),
        (cause: unknown) => void unreadable.push(`${response.url()}: ${String(cause)}`),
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

  await untilQuiet(() => seen);
  await Promise.all(pending);
  expect(unreadable).toEqual([]);
  expect(bodies).toHaveLength(seen);
  expect(bodies.length).toBeGreaterThan(2);
  for (const body of bodies) expect(body).not.toContain(FIXTURE_DSN_KEY);
  await expect(config.getByLabel("Telemetry DSN")).toHaveValue("");
});

/** The app settings form: the one holding the total sessions field. */
const settingsForm = (page: Page) =>
  page.locator("form", { has: page.getByLabel("Total sessions") });

/** Two pages in separate contexts, both on the App tab. */
async function twoTabs(browser: import("@playwright/test").Browser) {
  const contexts: BrowserContext[] = [];
  const open = async () => {
    const context = await browser.newContext();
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
    await settingsForm(a).getByRole("button", { name: "Save" }).click();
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
    await settingsForm(a).getByRole("button", { name: "Save" }).click();
    await expect(a.getByLabel("Total sessions")).toHaveValue("10");
    // B learns of the change live, yet its form still holds the version it was loaded at.
    await expect(b.getByLabel("Total sessions")).toHaveValue("10");

    await b.getByLabel("Total sessions").fill("11");
    await settingsForm(b).getByRole("button", { name: "Save" }).click();
    await expect(b.getByText(CONFLICT)).toBeVisible();

    await b.reload();
    await whenHydrated(b);
    await expect(b.getByLabel("Total sessions")).toHaveValue("10");
  } finally {
    await tabs.close();
  }
});

test("An http MCP server is added and listed with transport http", async ({ page }) => {
  await seedSettings(page);
  await page.goto("/settings?tab=mcp");
  await whenHydrated(page);
  await page.getByText("Add a server", { exact: true }).click();
  const form = page.getByRole("form", { name: "Add a server" });
  await form.getByLabel("Name").fill("remote");
  await form.getByLabel("Transport").selectOption("http");
  await expect(form.getByLabel("Command")).toHaveCount(0);
  await form.getByLabel("URL").fill("https://mcp.example.com/mcp");
  await form.getByLabel("Headers").fill("Authorization: Bearer ${T}");
  await form.getByLabel("Variables").fill("T");
  await form.getByRole("button", { name: "Add server" }).click();
  const row = page.getByRole("listitem", { name: "remote" });
  await expect(row).toBeVisible();
  await expect(row.locator("div > span", { hasText: /^http$/ })).toBeVisible();
});

const HELD_REFUSAL = "The project cannot be deleted while work is in progress: change Rate limit";

async function confirmDelete(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Delete project" }).click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
}

test("Delete confirmation keeps keyboard focus", async ({ page }) => {
  const seeded = await seedSettings(page);
  await page.goto(`/projects/${seeded.projectId}/settings`);
  await whenHydrated(page);
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page.getByRole("button", { name: "Confirm delete" })).toBeFocused();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Delete project" })).toBeFocused();
});

test("Disabled delete button is described", async ({ page }) => {
  const seeded = await seedSettings(page);
  await page.goto(`/projects/${seeded.heldProjectId}/settings`);
  await whenHydrated(page);
  await expect(page.getByRole("button", { name: "Delete project" })).toHaveAccessibleDescription(
    "The project cannot be deleted while work is in progress.",
  );
});

test("List refreshed in the same request", async ({ page }) => {
  const seeded = await seedSettings(page);
  const listCalls: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (url.includes("/_app/remote/") && url.includes("getProjects")) listCalls.push(url);
  });
  await page.goto(`/projects/${seeded.projectId}/settings`);
  await whenHydrated(page);
  await untilQuiet(() => listCalls.length);
  const before = listCalls.length;

  await confirmDelete(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("github.com/acme/settings-a")).toHaveCount(0);
  await expect(page.getByText("github.com/acme/settings-held")).toBeVisible();
  await untilQuiet(() => listCalls.length);
  expect(listCalls.length).toBe(before);
});

test("Server refuses a held project", async ({ page }) => {
  const seeded = await seedSettings(page);
  await page.goto(`/projects/${seeded.heldProjectId}/settings`);
  await whenHydrated(page);
  const button = page.getByRole("button", { name: "Delete project" });
  await expect(button).toBeDisabled();
  // The UI guard is only a hint: bypass it so the server is the one refusing.
  await button.evaluate((element) => element.removeAttribute("disabled"));
  await confirmDelete(page);
  await expect(page.getByText(HELD_REFUSAL)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm delete" })).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "The clone folder" })).toHaveCount(0);
  // The trigger is disabled again, so focus lands on the reason instead of falling to the body.
  await expect(
    page.getByText("The project cannot be deleted while work is in progress.", { exact: true }),
  ).toBeFocused();
  await page.goto("/");
  await expect(page.getByText("github.com/acme/settings-held")).toBeVisible();
});

test("Already deleted project", async ({ page, context }) => {
  const seeded = await seedSettings(page);
  const path = `/projects/${seeded.projectId}/settings`;
  await openLoaded(page, path, ["waitingForYou"]);
  const other = await context.newPage();
  await other.goto(path);
  await whenHydrated(other);
  await confirmDelete(other);
  await expect(other).toHaveURL(/\/$/);

  const failures: number[] = [];
  const listCalls: string[] = [];
  page.on("response", (response) => {
    if (response.status() >= 500) failures.push(response.status());
  });
  page.on("request", (request) => {
    const url = request.url();
    if (url.includes("/_app/remote/") && url.includes("getProjects")) listCalls.push(url);
  });
  await confirmDelete(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("github.com/acme/settings-a")).toHaveCount(0);
  await untilQuiet(() => listCalls.length);
  // The list comes with the form response, as on a successful delete.
  expect(listCalls).toEqual([]);
  expect(failures).toEqual([]);
});
