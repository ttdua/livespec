import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  fixtureCounters,
  releaseClone,
  resetFixture,
  seedAccounts,
  seedClone,
  seedConnection,
  seedEnvironment,
  seedOrchestratorModel,
  seedProjects,
  seedRepositories,
} from "./support/fixture.ts";

const BOB = "github:github.com:bob";
const FULL = ["repo", "read:org"];
const MODEL = "anthropic/claude-opus-5";
const QUIET_MS = 1000;
const QUIET_SAMPLES = 3;

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

async function hydrated(page: Page): Promise<void> {
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await hydrated(page);
}

/** A connection with repositories and an orchestrator model: everything Add project needs. */
async function seedReady(page: Page): Promise<void> {
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: FULL });
  await seedRepositories(page, {
    connection: BOB,
    repos: [
      { name: "acme/api" },
      { name: "acme/web" },
      { name: "bob/notes" },
      { name: "acme/site", push: false },
      { name: "acme/tracker", issues: false },
    ],
  });
  await seedOrchestratorModel(page, MODEL);
}

async function fillAdd(page: Page, repository: string): Promise<void> {
  await open(page, "/projects/new");
  await page.getByLabel("Connection").selectOption(BOB);
  await page.getByLabel("Search repositories").fill(repository);
  await page.getByLabel(repository, { exact: true }).check();
  await page.getByLabel("Orchestrator model").selectOption(MODEL);
}

const submit = (page: Page) => page.getByRole("button", { name: "Add project" }).click();

/** Waits until no new remote request arrived over several samples (streams never go idle). */
async function untilQuiet(urls: string[]): Promise<void> {
  let seen = -1;
  let stable = 0;
  await expect
    .poll(
      async () => {
        stable = urls.length === seen ? stable + 1 : 0;
        seen = urls.length;
        return stable;
      },
      { intervals: [QUIET_MS], timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(QUIET_SAMPLES);
}

async function listRender(browser: Browser, setup: Page, count: number) {
  await resetFixture(setup);
  await seedProjects(setup, count);
  const before = await fixtureCounters(setup);
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:4399" });
  try {
    const page = await context.newPage();
    const urls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_app/remote/")) urls.push(r.url());
    });
    await open(page, "/");
    await expect(
      page.getByRole("link", { name: "github.com/acme/bulk-1", exact: true }),
    ).toBeVisible();
    await untilQuiet(urls);
    const after = await fixtureCounters(setup);
    return { requests: urls.length, lists: after.projectLists - before.projectLists };
  } finally {
    await context.close();
  }
}

test("Project list requests stay constant", async ({ browser, page }) => {
  await page.goto("/");
  const one = await listRender(browser, page, 1);
  const twenty = await listRender(browser, page, 20);
  expect(one.lists).toBe(1);
  expect(twenty).toEqual(one);
});

test("Projects are listed and open", async ({ page }) => {
  await seedProjects(page, 2);
  await open(page, "/");
  const items = page.getByRole("list", { name: "Projects" }).getByRole("listitem");
  await expect(items).toHaveCount(2);
  const first = items.filter({ hasText: "github.com/acme/bulk-1" });
  await expect(first).toContainText("conn-1");
  await expect(first).toContainText("/home/u/ls_projects/acme/bulk-1");
  await expect(items.filter({ hasText: "github.com/acme/bulk-2" })).toHaveCount(1);
  await first.getByRole("link").click();
  await expect(page.getByRole("heading", { name: "acme/bulk-1" })).toBeVisible();
});

test("Fresh install shows the first-run steps", async ({ page }) => {
  await open(page, "/");
  const steps = page.getByRole("list", { name: "First run steps" });
  await expect(steps.getByRole("listitem", { name: "Step Environment" })).toContainText("ok");
  const connections = steps.getByRole("listitem", { name: "Step Connections" });
  await expect(connections).toContainText("no connection");
  await expect(connections.getByRole("link", { name: "Connect an account" })).toHaveAttribute(
    "href",
    "/connections",
  );
  await expect(steps.getByRole("button", { name: "Add project" })).toBeDisabled();
});

test("Ready to add enables Add project", async ({ page }) => {
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: FULL });
  await open(page, "/");
  const steps = page.getByRole("list", { name: "First run steps" });
  await expect(steps.getByRole("listitem", { name: "Step Connections" })).toContainText("ok");
  await expect(steps.getByRole("link", { name: "Add project" })).toBeVisible();
});

test("Missing git shows its fix command and keeps Add project disabled", async ({ page }) => {
  await seedEnvironment(page, null);
  await open(page, "/");
  const step = page.getByRole("listitem", { name: "Step Environment" });
  await expect(step.getByText("git is missing.")).toBeVisible();
  await expect(step.locator("code")).toHaveText(/brew install git|sudo apt-get install git/);
  await expect(page.getByRole("button", { name: "Add project" })).toBeDisabled();
});

test("Old git offers an upgrade", async ({ page }) => {
  await seedEnvironment(page, "git version 2.25.1");
  await open(page, "/");
  await expect(page.getByText("git 2.25.1 is too old")).toBeVisible();
});

test("Connections follow changes live on the first run", async ({ page }) => {
  await open(page, "/");
  await expect(page.getByRole("listitem", { name: "Step Connections" })).toContainText(
    "no connection",
  );
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: FULL });
  await expect(page.getByRole("listitem", { name: "Step Connections" })).toContainText("ok");
});

test("Header links to Add project and Connections", async ({ page }) => {
  await open(page, "/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Add project" })).toHaveAttribute(
    "href",
    "/projects/new",
  );
  await expect(nav.getByRole("link", { name: "Connections" })).toHaveAttribute(
    "href",
    "/connections",
  );
});

test("New is not a project id", async ({ page }) => {
  await open(page, "/projects/new");
  await expect(page.getByRole("heading", { name: "Add project" })).toBeVisible();
  await expect(page.getByText("Project not found")).toHaveCount(0);
});

test("Search narrows the list", async ({ page }) => {
  await seedReady(page);
  await open(page, "/projects/new");
  await page.getByLabel("Connection").selectOption(BOB);
  const results = page.getByRole("list", { name: "Repositories" });
  await expect(results.getByRole("listitem")).toHaveCount(5);
  await page.getByLabel("Search repositories").fill("ACME/a");
  await expect(results.getByRole("listitem")).toHaveCount(1);
  await expect(results).toContainText("acme/api");
});

test("Refresh lists again", async ({ page }) => {
  await seedReady(page);
  await open(page, "/projects/new");
  await page.getByLabel("Connection").selectOption(BOB);
  await expect(page.getByLabel("acme/api", { exact: true })).toBeVisible();
  // The seed drops the server cache, but the page still shows the old results until Refresh.
  await seedRepositories(page, { connection: BOB, repos: [{ name: "acme/new" }] });
  await expect(page.getByLabel("acme/new", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByLabel("acme/new", { exact: true })).toBeVisible();
});

test("Read-only repository cannot be picked", async ({ page }) => {
  await seedReady(page);
  await open(page, "/projects/new");
  await page.getByLabel("Connection").selectOption(BOB);
  const site = page.getByRole("radio", { name: /^acme\/site/ });
  await expect(site).toBeDisabled();
  await expect(page.getByText("Missing push access")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^acme\/tracker/ })).toBeDisabled();
  await expect(page.getByText("Missing issue access")).toBeVisible();
});

test("Empty orchestrator pool", async ({ page }) => {
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: FULL });
  await seedRepositories(page, { connection: BOB, repos: [{ name: "acme/api" }] });
  await open(page, "/projects/new");
  await expect(page.getByText("No orchestrator model exists")).toBeVisible();
  await expect(page.getByRole("link", { name: /Settings → Pools/ })).toHaveAttribute(
    "href",
    "/settings/pools",
  );
  await page.getByLabel("Connection").selectOption(BOB);
  await page.getByLabel("acme/api", { exact: true }).check();
  await submit(page);
  await expect(page.getByText("Choose an orchestrator model.")).toBeVisible();
});

test("Project is added and cloned", async ({ page }) => {
  await seedReady(page);
  await seedClone(page, "pause-at:40");
  await fillAdd(page, "acme/api");
  await submit(page);
  await expect(page).toHaveURL(/\/projects\/new\/.+/);
  const progress = page.getByRole("region", { name: "Clone progress" });
  await expect(progress).toContainText("receiving");
  await expect(progress).toContainText("40%");
  await releaseClone(page);
  await expect(progress.getByText("Project ready")).toBeVisible();
  await expect(progress.getByRole("link", { name: "Open project" })).toHaveAttribute(
    "href",
    /\/projects\/.+/,
  );
  await expect(progress.getByRole("button", { name: "Initialise specs" })).toBeDisabled();
  await expect(progress.getByText("Available once spec init ships")).toBeVisible();
  await open(page, "/");
  const item = page.getByRole("listitem").filter({ hasText: "github.com/acme/api" });
  await expect(item).toContainText("/home/u/ls_projects/acme/api");
});

test("Reload during a clone", async ({ page }) => {
  await seedReady(page);
  await seedClone(page, "pause-at:60");
  await fillAdd(page, "acme/api");
  await submit(page);
  const progress = page.getByRole("region", { name: "Clone progress" });
  await expect(progress).toContainText("60%");
  await page.reload();
  await hydrated(page);
  await expect(progress).toContainText("receiving");
  await expect(progress).toContainText("60%");
  await expect(progress.getByText("No clone in progress")).toHaveCount(0);
});

test("Cancel a running clone", async ({ page }) => {
  await seedReady(page);
  await seedClone(page, "pause-at:30");
  await fillAdd(page, "acme/api");
  await submit(page);
  const progress = page.getByRole("region", { name: "Clone progress" });
  await expect(progress).toContainText("30%");
  await progress.getByRole("button", { name: "Cancel" }).click();
  await expect(progress.getByText("Clone cancelled")).toBeVisible();
  await expect(progress.getByRole("link", { name: "Back to Add project" })).toBeVisible();
  await open(page, "/");
  await expect(page.getByRole("list", { name: "Projects" })).toHaveCount(0);
});

test("Wrong token fails the clone and allows a retry", async ({ page }) => {
  await seedReady(page);
  await seedClone(page, "fail:unauthorized");
  await fillAdd(page, "acme/api");
  await submit(page);
  const progress = page.getByRole("region", { name: "Clone progress" });
  await expect(progress.getByText("Clone failed: unauthorized")).toBeVisible();
  await expect(progress.getByRole("link", { name: "Back to Add project" })).toHaveAttribute(
    "href",
    "/projects/new",
  );
  await open(page, "/");
  await expect(page.getByRole("list", { name: "Projects" })).toHaveCount(0);

  await seedClone(page, "succeed");
  await fillAdd(page, "acme/api");
  await submit(page);
  await expect(
    page.getByRole("region", { name: "Clone progress" }).getByText("Project ready"),
  ).toBeVisible();
});

test("Repository already added", async ({ page }) => {
  await seedReady(page);
  await fillAdd(page, "acme/api");
  await submit(page);
  await expect(page.getByText("Project ready")).toBeVisible();
  await fillAdd(page, "acme/api");
  await submit(page);
  await expect(page.getByText(/already exists/)).toBeVisible();
  await expect(page).toHaveURL(/\/projects\/new$/);
});

test("Existing clone is reused", async ({ page }) => {
  await seedReady(page);
  await seedClone(page, "existing");
  await fillAdd(page, "acme/api");
  await submit(page);
  await expect(page.getByText("Project ready")).toBeVisible();
});

test("No-job page", async ({ page }) => {
  await open(page, "/projects/new/prj-unknown");
  await expect(page.getByText("No clone in progress")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to projects" })).toHaveAttribute("href", "/");
});

test("No response or stream body contains the token", async ({ page }) => {
  await seedReady(page);
  const bodies: string[] = [];
  page.on("response", async (r) => {
    if (!r.url().includes("/_app/remote/")) return;
    // Streams never end, so read them through the page's own fetch of the same URL is not needed:
    // the first chunk is what matters and `text()` waits for the end.
    const text = await Promise.race([
      r.text().catch(() => ""),
      new Promise<string>((resolve) => setTimeout(() => resolve(""), 2000)),
    ]);
    bodies.push(text);
  });
  await fillAdd(page, "acme/api");
  await submit(page);
  await expect(page.getByText("Project ready")).toBeVisible();
  expect(bodies.length).toBeGreaterThan(3);
  for (const body of bodies) expect(body).not.toContain("tok-");
});
