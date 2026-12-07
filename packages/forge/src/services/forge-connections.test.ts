import { describe, expect, test } from "bun:test";
import { ManualClock } from "@livespec/contracts/fakes";
import {
  FakeGhCli,
  FakeTeaLogins,
  InMemoryConnectionRepository,
  recordingLogger,
} from "../testing.ts";
import { createAccountDirectory } from "./account-directory.ts";
import { createForgeConnections } from "./forge-connections.ts";

function setup() {
  const gh = new FakeGhCli();
  const tea = new FakeTeaLogins();
  const repo = new InMemoryConnectionRepository();
  const clock = new ManualClock(new Date("2026-12-07T00:00:00Z"));
  const { logger, records } = recordingLogger();
  const connections = createForgeConnections({
    directory: createAccountDirectory({ gh, tea }),
    repo,
    clock,
    logger,
  });
  gh.setAccounts([{ host: "github.com", user: "bob" }]);
  return { gh, tea, repo, clock, records, connections };
}

const BOB = "github:github.com:bob";

describe("forge connections", () => {
  test("Connect a discovered account", async () => {
    const { connections, repo, clock } = setup();
    const r = await connections.connect(BOB);
    expect(r.ok && r.value.ref).toBe(BOB);
    expect(r.ok && r.value.connectedAt).toEqual(clock.now());
    expect(await repo.list()).toHaveLength(1);
    const got = await connections.get(BOB);
    expect(got.ok).toBe(true);
    expect(await connections.list()).toHaveLength(1);
  });

  test("Connect twice keeps the first connectedAt", async () => {
    const { connections, clock } = setup();
    const first = await connections.connect(BOB);
    clock.advance(10_000);
    const second = await connections.connect(BOB);
    if (!first.ok || !second.ok) throw new Error("connect failed");
    expect(second.value.connectedAt).toEqual(first.value.connectedAt);
  });

  test("Account no longer logged in", async () => {
    const { connections, gh, repo } = setup();
    gh.setAccounts([]);
    const r = await connections.connect(BOB);
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(await repo.list()).toEqual([]);
  });

  test("Source unavailable while connecting", async () => {
    const { connections, gh, repo } = setup();
    gh.failList("unavailable");
    const r = await connections.connect(BOB);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(await repo.list()).toEqual([]);
  });

  test("a gh failure does not block a Gitea connect", async () => {
    const { connections, gh, tea } = setup();
    gh.failList("unavailable");
    tea.set([{ name: "work", url: "https://git.example", user: "dana", token: "t" }]);
    expect((await connections.connect("gitea:git.example:work")).ok).toBe(true);
  });

  test("Unknown reference", async () => {
    const { connections, repo } = setup();
    const r = await connections.connect("nonsense");
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(await repo.list()).toEqual([]);
    const g = await connections.get("github:github.com:nobody");
    expect(!g.ok && g.error.code).toBe("not-found");
  });

  test("logs carry the reference only", async () => {
    const { connections, records, tea } = setup();
    tea.set([{ name: "work", url: "https://git.example", user: "dana", token: "SECRET" }]);
    await connections.connect(BOB);
    expect(records.length).toBeGreaterThan(0);
    expect(JSON.stringify(records)).toContain(BOB);
    expect(JSON.stringify(records)).not.toContain("SECRET");
  });
});
