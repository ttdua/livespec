import { expect, test, type Browser, type Page } from "@playwright/test";
import { fixtureCounters, resetFixture, seedAccounts, seedConnection } from "./support/fixture.ts";
import { quietFor } from "./support/quiet.ts";

const BOB = "github:github.com:bob";
const FULL = ["repo", "read:org"];
const QUIET_MS = 1000;
const QUIET_SAMPLES = 3;
const NO_CHECK_MS = 2000;

test.beforeEach(async ({ page }) => {
  await resetFixture(page);
});

/** Opens the page and waits for hydration, so clicks reach the handlers. */
async function openConnections(page: Page): Promise<void> {
  await page.goto("/connections");
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

const row = (page: Page, ref: string) => page.getByRole("listitem").filter({ hasText: ref });

async function seedUsers(page: Page, users: string[]): Promise<void> {
  await seedAccounts(page, { github: users, gitea: [] });
  for (const user of users) {
    await seedConnection(page, { ref: `github:github.com:${user}`, scopes: FULL });
  }
}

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

/** Opens `/connections` in a fresh context and returns its remote request count. */
async function openWith(browser: Browser, setup: Page, users: string[]): Promise<number> {
  await resetFixture(setup);
  await seedUsers(setup, users);
  const before = await fixtureCounters(setup);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const urls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_app/remote/")) urls.push(r.url());
    });
    await openConnections(page);
    for (const user of users) await expect(row(page, `github:github.com:${user}`)).toBeVisible();
    await untilQuiet(urls);
    const after = await fixtureCounters(setup);
    expect({ ...after, projectLists: 0 }).toEqual({ ...before, projectLists: 0 });
    return urls.length;
  } finally {
    await context.close();
  }
}

test("Listing makes no forge call", async ({ browser, page }) => {
  await page.goto("/");
  const one = await openWith(browser, page, ["u1"]);
  const five = await openWith(browser, page, ["u1", "u2", "u3", "u4", "u5"]);
  expect(one).toBeGreaterThan(0);
  expect(five).toBe(one);
});

test("Missing scope shows the fix command", async ({ page }) => {
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: ["repo"] });
  await openConnections(page);
  const bob = row(page, BOB);
  await expect(bob.getByText("read:org", { exact: true })).toBeVisible();
  await expect(bob.locator("code")).toHaveText("gh auth refresh -h github.com -u bob -s read:org");
});

test("Gitea missing scope shows the token steps", async ({ page }) => {
  await seedAccounts(page, { github: [], gitea: ["work"] });
  await seedConnection(page, { ref: "gitea:gitea.example.com:work", scopes: ["read:user"] });
  await openConnections(page);
  const work = row(page, "gitea:gitea.example.com:work");
  await expect(work.getByText("write:issue").first()).toBeVisible();
  await expect(work.getByRole("link", { name: /applications/ })).toBeVisible();
  await expect(work.locator("code", { hasText: "tea login delete work" })).toBeVisible();
  await expect(work.locator("code", { hasText: "tea login add --name work" })).toBeVisible();
});

test("Another tab checks again", async ({ context, page }) => {
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: ["repo"] });
  await openConnections(page);
  const other = await context.newPage();
  await openConnections(other);
  await expect(row(other, BOB).getByText("read:org", { exact: true })).toBeVisible();
  await other.evaluate(() => {
    Reflect.set(window, "stillHere", true);
  });

  await seedConnection(page, { ref: BOB, scopes: FULL });
  await row(page, BOB).getByRole("button", { name: "Check again" }).click();
  await expect(row(page, BOB).getByText("All required scopes granted")).toBeVisible();

  await expect(row(other, BOB).getByText("All required scopes granted")).toBeVisible();
  await expect(row(other, BOB).locator("code")).toHaveCount(0);
  expect(await other.evaluate(() => Reflect.get(window, "stillHere"))).toBe(true);
});

test("Check again sets the list", async ({ page }) => {
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: ["repo"] });
  await openConnections(page);
  await expect(row(page, BOB).getByText("read:org", { exact: true })).toBeVisible();
  await seedConnection(page, { ref: BOB, scopes: FULL });
  // Let the page settle so only the check's requests are counted below.
  await quietFor(page, QUIET_MS, "the page settles so only the check's requests are counted");

  const urls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/_app/remote/")) urls.push(r.url());
  });
  await row(page, BOB).getByRole("button", { name: "Check again" }).click();
  await expect(row(page, BOB).getByText("All required scopes granted")).toBeVisible();
  await quietFor(page, NO_CHECK_MS, "no getConnections or extra checkConnection after a check");

  expect(urls.filter((u) => u.includes("checkConnection"))).toHaveLength(1);
  expect(urls.filter((u) => u.includes("getConnections"))).toEqual([]);
});

test("Check fails keeps the previous report", async ({ page }) => {
  await seedAccounts(page, { github: ["bob"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: ["repo"] });
  await openConnections(page);
  await seedConnection(page, { ref: BOB, scopes: FULL, checkFails: "unavailable" });
  await row(page, BOB).getByRole("button", { name: "Check again" }).click();
  await expect(row(page, BOB).getByText("Check failed: unavailable")).toBeVisible();
  await expect(row(page, BOB).getByText("read:org", { exact: true })).toBeVisible();
});

test("Connect an account", async ({ page }) => {
  await seedAccounts(page, { github: ["bob"], gitea: ["work"] });
  await openConnections(page);
  await expect(page.getByText("No connections yet")).toBeVisible();
  await page.getByRole("button", { name: "Connect" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect an account" });
  await expect(dialog.getByRole("group", { name: "GitHub" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Gitea" })).toBeVisible();
  await dialog.getByLabel("bob").check();
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(row(page, BOB)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("dialog").getByLabel("bob")).toHaveCount(0);
});

test("gh unavailable still offers tea logins", async ({ page }) => {
  await seedAccounts(page, { github: [], gitea: ["work"], ghFails: "unavailable" });
  await openConnections(page);
  await page.getByRole("button", { name: "Connect" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("work")).toBeVisible();
  await expect(dialog.getByText("GitHub accounts could not be read")).toBeVisible();
});

test("No response body contains the token", async ({ page }) => {
  await seedAccounts(page, { github: ["bob", "amy"], gitea: [] });
  await seedConnection(page, { ref: BOB, scopes: FULL });
  const bodies: string[] = [];
  page.on("response", async (r) => {
    // The live stream never ends: its body is not read.
    if (r.url().includes("connectionsVersion")) return;
    bodies.push(await r.text().catch(() => ""));
  });
  await openConnections(page);
  await row(page, BOB).getByRole("button", { name: "Check again" }).click();
  await expect(row(page, BOB).getByText("All required scopes granted")).toBeVisible();
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByRole("dialog").getByLabel("amy").check();
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await expect(row(page, "github:github.com:amy")).toBeVisible();
  expect(bodies.length).toBeGreaterThan(3);
  for (const body of bodies) expect(body).not.toContain("tok-");
});
