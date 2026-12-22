import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import {
  FakeGhCli,
  FakeGiteaProbe,
  FakeGithubScopes,
  FakeTeaLogins,
  InMemoryConnectionRepository,
  recordingLogger,
} from "../testing.ts";
import { createAccountDirectory } from "../../src/services/account-directory.ts";
import { createForgeConnections } from "../../src/services/forge-connections.ts";

function setup() {
  const gh = new FakeGhCli();
  const tea = new FakeTeaLogins();
  const githubScopes = new FakeGithubScopes();
  const giteaProbe = new FakeGiteaProbe();
  const repo = new InMemoryConnectionRepository();
  const clock = new ManualClock(new Date("2026-12-07T00:00:00Z"));
  const { logger, records } = recordingLogger();
  const bus = new InMemoryEventBus();
  const connections = createForgeConnections({
    directory: createAccountDirectory({ gh, tea }),
    repo,
    clock,
    logger,
    bus,
    ids: new SequentialIdGenerator(),
  });
  gh.setAccounts([
    { host: "github.com", user: "bob" },
    ...["u1", "u2", "u3", "u4"].map((user) => ({ host: "github.com", user })),
  ]);
  return { gh, tea, githubScopes, giteaProbe, repo, clock, records, connections, bus };
}

const BOB = "github:github.com:bob";

describe("forge connections", () => {
  test("Connect a discovered account", async () => {
    const { connections, repo, clock } = setup();
    const r = await connections.connect(BOB);
    expect(r.ok && r.value.ref).toBe(BOB);
    expect(r.ok && [r.value.forge, r.value.host, r.value.user]).toEqual([
      "github",
      "github.com",
      "bob",
    ]);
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

  test("Connect publishes", async () => {
    const { connections, repo, bus, clock } = setup();
    const seen: unknown[] = [];
    bus.subscribe("forge.connection-changed", async () => {
      seen.push((await repo.get(BOB))?.ref);
    });
    await connections.connect(BOB);
    expect(bus.published).toEqual([
      {
        id: idOf("event", "event-1"),
        type: "forge.connection-changed",
        occurredAt: clock.now(),
        payload: { connectionKey: BOB },
      },
    ]);
    expect(seen).toEqual([BOB]);
  });

  test("Connect twice publishes once", async () => {
    const { connections, bus } = setup();
    await connections.connect(BOB);
    await connections.connect(BOB);
    expect(await connections.list()).toHaveLength(1);
    expect(bus.published).toHaveLength(1);
  });

  test("Connect failures publish nothing", async () => {
    const { connections, gh, bus } = setup();
    await connections.connect("nonsense");
    gh.failList("unavailable");
    await connections.connect(BOB);
    expect(bus.published).toEqual([]);
  });

  test("List returns the last reports", async () => {
    const { connections, repo, clock, tea } = setup();
    tea.set([{ name: "work", url: "https://git.example", user: "dana", token: "t" }]);
    await connections.connect(BOB);
    await connections.connect("gitea:git.example:work");
    const missing = {
      status: "missing",
      missing: ["read:org"],
      fix: { kind: "command", command: "gh auth refresh -h github.com -u bob -s read:org" },
    } as const;
    const first = clock.now();
    await repo.saveReport(BOB, missing, first);
    clock.advance(1_000);
    const second = clock.now();
    await repo.saveReport("gitea:git.example:work", { status: "ok" }, second);
    const rows = await connections.list();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.ref === BOB)?.scope).toEqual({ report: missing, checkedAt: first });
    expect(rows.find((r) => r.ref === "gitea:git.example:work")?.scope).toEqual({
      report: { status: "ok" },
      checkedAt: second,
    });
  });

  test("Never checked", async () => {
    const { connections } = setup();
    await connections.connect(BOB);
    const [row] = await connections.list();
    expect(row?.ref).toBe(BOB);
    expect(row?.scope).toBeUndefined();
  });

  test("Listing calls no forge", async () => {
    const { connections, gh, tea, githubScopes, giteaProbe } = setup();
    for (const user of ["bob", "u1", "u2", "u3", "u4"]) {
      await connections.connect(`github:github.com:${user}`);
    }
    gh.calls.length = 0;
    let teaReads = 0;
    const list = tea.list.bind(tea);
    tea.list = async () => {
      teaReads++;
      return list();
    };
    expect(await connections.list()).toHaveLength(5);
    expect(gh.calls).toEqual([]);
    expect(teaReads).toBe(0);
    expect(githubScopes.calls).toEqual([]);
    expect(giteaProbe.calls).toEqual([]);
  });
});
