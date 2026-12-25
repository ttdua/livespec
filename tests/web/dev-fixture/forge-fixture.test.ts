import { describe, expect, test } from "bun:test";
import { createAccountDirectory, createTokenSource, type Connection } from "@livespec/forge";
import { noopLogger, systemClockForTests } from "./support.ts";
import { createFixtureCounters } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-counters.ts";
import { createForgeFixture } from "../../../apps/web/src/lib/features/dev-fixture/server/forge-fixture.ts";

const bob: Connection = {
  ref: "github:github.com:bob",
  forge: "github",
  host: "github.com",
  user: "bob",
  connectedAt: new Date(0),
};

function setup() {
  const counters = createFixtureCounters();
  return { counters, forge: createForgeFixture(counters) };
}

describe("forge fixture", () => {
  test("seeded accounts reach the real account directory through the wrappers", async () => {
    const { forge, counters } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: ["work"] });
    const directory = createAccountDirectory({ gh: forge.adapters.gh, tea: forge.adapters.tea });
    const listed = await directory.list();
    expect(listed.accounts.map((a) => a.ref)).toEqual([
      "github:github.com:bob",
      "gitea:gitea.example.com:work",
    ]);
    expect(counters.snapshot().ghCalls).toBe(1);
  });

  test("ghFails makes the gh account list fail", async () => {
    const { forge } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: [], ghFails: "unavailable" });
    const listed = await forge.adapters.gh.listAccounts();
    expect(listed.ok).toBe(false);
  });

  test("a second seedAccounts replaces the first", async () => {
    const { forge } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: ["work"], ghFails: "unavailable" });
    forge.seedAccounts({ github: ["amy"], gitea: [] });
    const listed = await forge.adapters.gh.listAccounts();
    expect(listed.ok && listed.value.map((a) => a.user)).toEqual(["amy"]);
    expect(forge.accountOf("github:github.com:bob")).toBeUndefined();
    expect(forge.accountOf("gitea:gitea.example.com:work")).toBeUndefined();
    expect((await forge.adapters.tea.list()).length).toBe(0);
    expect((await forge.adapters.gh.readToken("github.com", "bob")).ok).toBe(false);
  });

  test("a second seedAccounts with the same user drops repositories and scope state", async () => {
    const { forge } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: [] });
    forge.addRepositories(bob.ref, [{ name: "acme/api" }]);
    forge.setScopes(bob.ref, []);
    forge.failCheck(bob.ref, "unavailable");
    forge.seedAccounts({ github: ["bob"], gitea: [] });
    const made = forge.factories.github.forConnection(bob);
    if (!made.ok) throw new Error("factory refused");
    const listed = await made.value.listRepositories();
    expect(listed.ok && listed.value).toEqual([]);
    const read = await forge.adapters.githubScopes.read("github.com", "tok-bob");
    expect(read.ok && read.value).toEqual(["repo", "read:org"]);
  });

  test("a token read is counted and returns tok-<user>", async () => {
    const { forge, counters } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: [] });
    const tokens = createTokenSource({
      gh: forge.adapters.gh,
      tea: forge.adapters.tea,
      clock: systemClockForTests,
      logger: noopLogger,
      knownTokens: forge.adapters.knownTokens,
    });
    const token = await tokens.fresh(bob);
    expect(token.ok && token.value).toBe("tok-bob");
    expect(counters.snapshot().tokenReads).toBe(1);
  });

  test("reset drops accounts and repositories; the counters keep counting", async () => {
    const { forge, counters } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: [] });
    forge.addRepositories(bob.ref, [{ name: "acme/api" }]);
    await forge.adapters.gh.listAccounts();
    forge.reset();
    const listed = await forge.adapters.gh.listAccounts();
    expect(listed.ok && listed.value).toEqual([]);
    expect(forge.accountOf(bob.ref)).toBeUndefined();
    expect(counters.snapshot().ghCalls).toBe(2);
  });

  test("scope wrappers report the seeded scopes and count checks", async () => {
    const { forge, counters } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: ["work"] });
    forge.setScopes(bob.ref, ["repo"]);
    const granted = await forge.adapters.githubScopes.read("github.com", "tok-bob");
    expect(granted.ok && granted.value).toEqual(["repo"]);
    forge.setScopes("gitea:gitea.example.com:work", ["write:repository"]);
    const missing = await forge.adapters.giteaProbe.run("https://gitea.example.com", "tok-work");
    expect(missing.ok && missing.value).toEqual(["write:issue", "read:user", "read:organization"]);
    expect(counters.snapshot().scopeChecks).toBe(2);
  });

  test("failCheck fails the check of that connection only", async () => {
    const { forge } = setup();
    forge.seedAccounts({ github: ["bob", "amy"], gitea: [] });
    forge.failCheck(bob.ref, "rate-limited");
    const failed = await forge.adapters.githubScopes.read("github.com", "tok-bob");
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe("rate-limited");
    expect((await forge.adapters.githubScopes.read("github.com", "tok-amy")).ok).toBe(true);
    forge.failCheck(bob.ref, undefined);
    expect((await forge.adapters.githubScopes.read("github.com", "tok-bob")).ok).toBe(true);
  });

  test("the factories return one seeded InMemoryForge per connection", async () => {
    const { forge } = setup();
    forge.seedAccounts({ github: ["bob", "amy"], gitea: [] });
    const urls = forge.addRepositories(bob.ref, [
      { name: "acme/api", push: false },
      { name: "acme/web" },
    ]);
    expect(urls).toEqual(["https://github.com/acme/api.git", "https://github.com/acme/web.git"]);
    const made = forge.factories.github.forConnection(bob);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const listed = await made.value.listRepositories();
    expect(listed.ok && listed.value.map((r) => [r.repo.name, r.permissions.push])).toEqual([
      ["api", false],
      ["web", true],
    ]);
    const other = forge.factories.github.forConnection({ ...bob, ref: "github:github.com:amy" });
    const empty = other.ok ? await other.value.listRepositories() : undefined;
    expect(empty?.ok && empty.value).toEqual([]);
  });

  test("getItems is counted as forgeReads and obeys failItemReads", async () => {
    const { forge, counters } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: [] });
    forge.addRepositories(bob.ref, [{ name: "acme/api" }]);
    forge.seedItem(bob.ref, "acme/api", { number: 12, kind: "issue", title: "a", state: "open" });
    const made = forge.factories.github.forConnection(bob);
    if (!made.ok) throw new Error("no forge");
    const repo = { host: "github.com", owner: "acme", name: "api" };

    const read = await made.value.getItems(repo, [12]);
    expect(read.ok && read.value.map((i) => i.number)).toEqual([12]);
    forge.failItemReads(bob.ref, true);
    const failed = await made.value.getItems(repo, [12]);
    expect(!failed.ok && failed.error.code).toBe("unavailable");

    expect(counters.snapshot()).toMatchObject({ forgeReads: 2, forgeLists: 0 });
  });

  test("seeding repositories for an unknown connection is an error", () => {
    const { forge } = setup();
    expect(() => forge.addRepositories(bob.ref, [{ name: "acme/api" }])).toThrow(
      "no seeded account",
    );
  });

  test("dropAfterListings makes gh list no account after that many listings", async () => {
    const { forge } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: [], dropAfterListings: 1 });
    const directory = createAccountDirectory({ gh: forge.adapters.gh, tea: forge.adapters.tea });
    expect((await directory.list()).accounts.map((a) => a.ref)).toEqual([bob.ref]);
    expect((await directory.list()).accounts).toEqual([]);
  });

  test("addAccount after seedAccounts keeps the seeded accounts", async () => {
    const { forge } = setup();
    forge.seedAccounts({ github: ["bob"], gitea: ["work"] });
    const ref = forge.addAccount("chat-fixture");
    const directory = createAccountDirectory({ gh: forge.adapters.gh, tea: forge.adapters.tea });
    const refs = (await directory.list()).accounts.map((a) => a.ref);
    expect(refs).toEqual([
      "github:github.com:bob",
      "github:github.com:chat-fixture",
      "gitea:gitea.example.com:work",
    ]);
    expect(ref).toBe("github:github.com:chat-fixture");
    expect(forge.accountOf("github:github.com:bob")).toBeDefined();
  });
});
