import { beforeEach, test, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenLoaded } from "../../e2e/pending.ts";
import { fixtureCounters, seedAccounts, seedConnection } from "./support/connections-seed.ts";
import { openLoaded } from "./support/loaded-screen.ts";
import { quietFor } from "./support/quiet-window.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openSettled } from "./support/settled-page.ts";
import {
  finishedBodies,
  keepResourceTimings,
  trackRemote,
  untilQuiet,
} from "./support/tracking.ts";

const BOB = "github:github.com:bob";
const FULL = ["repo", "read:org"];
const QUIET_MS = 1000;
const NO_CHECK_MS = 2000;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const row = (screen: WebScreen, ref: string) =>
  screen.getByRole("listitem").filter({ hasText: ref });

async function seedUsers(screen: WebScreen, users: string[]): Promise<void> {
  await seedAccounts(screen, { github: users, gitea: [] });
  for (const user of users) {
    await seedConnection(screen, { ref: `github:github.com:${user}`, scopes: FULL });
  }
}

/** Opens `/connections` in a fresh session and returns its remote request count. */
async function openWith(
  launch: WebFixtures["launch"],
  setup: WebScreen,
  users: string[],
): Promise<number> {
  await resetFixture(setup);
  await seedUsers(setup, users);
  const before = await fixtureCounters(setup);
  const session = await launch({ name: `accounts-${users.length}` });
  try {
    const tracker = await trackRemote(session);
    await openSettled(session.screen, "/connections");
    for (const user of users) {
      await expect(row(session.screen, `github:github.com:${user}`)).toBeVisible();
    }
    await untilQuiet(() => tracker.count);
    const after = await fixtureCounters(setup);
    expect({ ...after, projectLists: 0 }).toEqual({ ...before, projectLists: 0 });
    return tracker.count;
  } finally {
    await session.dispose();
  }
}

test("Listing makes no forge call", async ({ launch, screen }) => {
  const one = await openWith(launch, screen, ["u1"]);
  const five = await openWith(launch, screen, ["u1", "u2", "u3", "u4", "u5"]);
  expect(one).toBeGreaterThan(0);
  expect(five).toBe(one);
});

test("Missing scope shows the fix command", async ({ screen }) => {
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: ["repo"] });
  await openSettled(screen, "/connections");
  const bob = row(screen, BOB);
  await expect(bob.getByText("read:org", { exact: true })).toBeVisible();
  await expect(screen.locator("code", { within: bob })).toHaveText(
    "gh auth refresh -h github.com -u bob -s read:org",
  );
});

test("Gitea missing scope shows the token steps", async ({ screen }) => {
  await seedAccounts(screen, { github: [], gitea: ["work"] });
  await seedConnection(screen, { ref: "gitea:gitea.example.com:work", scopes: ["read:user"] });
  await openSettled(screen, "/connections");
  const work = row(screen, "gitea:gitea.example.com:work");
  await expect(work.getByText("write:issue", { exact: false }).first()).toBeVisible();
  await expect(work.getByRole("link", /applications/)).toBeVisible();
  const code = screen.locator("code", { within: work });
  await expect(code.filter({ hasText: "tea login delete work" })).toBeVisible();
  await expect(code.filter({ hasText: "tea login add --name work" })).toBeVisible();
});

test("Another tab checks again", async ({ agent, context, screen }) => {
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: ["repo"] });
  await openSettled(screen, "/connections");
  const other = await context.newScreen();
  await openSettled(other, "/connections");
  await expect(row(other, BOB).getByText("read:org", { exact: true })).toBeVisible();
  await expect(other.locator("code", { within: row(other, BOB) })).toBeVisible();
  await other.evaluate(() => {
    Reflect.set(window, "stillHere", true);
    return null;
  });

  await seedConnection(screen, { ref: BOB, scopes: FULL });
  await expect(row(screen, BOB).getByText("read:org", { exact: true })).toBeVisible();
  await agent.act("Click the Check again button");
  await expect(row(screen, BOB).getByText("All required scopes granted")).toBeVisible();

  await expect(row(other, BOB).getByText("All required scopes granted")).toBeVisible();
  await expect(other.locator("code", { within: row(other, BOB) })).toHaveCount(0);
  expect(await other.evaluate(() => Reflect.get(window, "stillHere"))).toBe(true);
});

test("Check again sets the list", async ({ agent, context, screen }) => {
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: ["repo"] });
  const loaded = await openLoaded(context, screen, "/connections", [
    "getConnections",
    "connectionsVersion",
  ]);
  await whenLoaded(screen);
  await expect(row(screen, BOB).getByText("read:org", { exact: true })).toBeVisible();
  await seedConnection(screen, { ref: BOB, scopes: FULL });
  await quietFor(QUIET_MS, "the page settles so only the check's requests are counted");

  const names = await loaded.remoteRequestsOf(
    () => agent.act("Click the Check again button"),
    async () => {
      await expect(row(screen, BOB).getByText("All required scopes granted")).toBeVisible();
      await quietFor(NO_CHECK_MS, "no getConnections or extra checkConnection after a check");
    },
  );

  expect(names.filter((n) => n === "checkConnection")).toHaveLength(1);
  expect(names).not.toContain("getConnections");
});

test("Check fails keeps the previous report", async ({ agent, screen }) => {
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: ["repo"] });
  await openSettled(screen, "/connections");
  await expect(row(screen, BOB).getByText("read:org", { exact: true })).toBeVisible();
  await seedConnection(screen, { ref: BOB, scopes: FULL, checkFails: "unavailable" });
  await agent.act("Click the Check again button");
  await expect(row(screen, BOB).getByText("Check failed: unavailable")).toBeVisible();
  await expect(row(screen, BOB).getByText("read:org", { exact: true })).toBeVisible();
});

test("Connect an account", async ({ agent, screen }) => {
  await seedAccounts(screen, { github: ["bob"], gitea: ["work"] });
  await openSettled(screen, "/connections");
  await expect(screen.getByText("No connections yet", { exact: false })).toBeVisible();
  await agent.act("Click the Connect button");
  const dialog = screen.getByRole("dialog", "Connect an account");
  await expect(dialog.getByRole("group", "GitHub")).toBeVisible();
  await expect(dialog.getByRole("group", "Gitea")).toBeVisible();
  const bob = dialog.getByLabel("bob", { exact: false });
  await expect(bob).toBeVisible();
  await agent.act(
    "In the Connect an account dialog, select the bob account, then click the dialog's Connect button",
  );
  await expect(row(screen, BOB)).toBeVisible();
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await agent.act("Click the Connect button");
  // The other account shows the list is loaded, so the absence of bob is not just a pending list.
  await expect(screen.getByRole("dialog").getByLabel("work", { exact: false })).toBeVisible();
  await expect(screen.getByRole("dialog").getByLabel("bob", { exact: false })).toHaveCount(0);
});

test("gh unavailable still offers tea logins", async ({ agent, screen }) => {
  await seedAccounts(screen, { github: [], gitea: ["work"], ghFails: "unavailable" });
  await openSettled(screen, "/connections");
  await agent.act("Click the Connect button");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByLabel("work", { exact: false })).toBeVisible();
  await expect(
    dialog.getByText("GitHub accounts could not be read", { exact: false }),
  ).toBeVisible();
});

test("No response body contains the token", async ({ launch, screen }) => {
  await seedAccounts(screen, { github: ["bob", "amy"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: ["repo"] });
  // A session of its own: nothing is in flight when its tracker starts.
  const session = await launch({ name: "watched" });
  const page = session.screen;
  await keepResourceTimings(session);
  const tracker = await session.trackRequests(/./);
  await openSettled(page, "/connections");
  await expect(row(page, BOB).getByText("read:org", { exact: true })).toBeVisible();
  await seedConnection(screen, { ref: BOB, scopes: FULL });
  await session.agent.act("Click the Check again button");
  await expect(row(page, BOB).getByText("All required scopes granted")).toBeVisible();
  await session.agent.act("Click the Connect button");
  await expect(page.getByRole("dialog").getByLabel("amy", { exact: false })).toBeVisible();
  await session.agent.act(
    "In the Connect an account dialog, select the amy account, then click the dialog's Connect button",
  );
  await expect(row(page, "github:github.com:amy")).toBeVisible();
  await untilQuiet(() => tracker.count);
  const { bodies, skipped, pending, failed } = await finishedBodies(page, tracker);
  expect(bodies.length).toBeGreaterThan(3);
  expect(skipped.map((url) => url.replace(/^.*\/_app\/remote\/[^/]+\//, ""))).toEqual([
    "connectionsVersion",
  ]);
  expect(pending).toEqual([]);
  expect(failed).toEqual([]);
  for (const body of bodies) expect(body).not.toContain("tok-");
});
