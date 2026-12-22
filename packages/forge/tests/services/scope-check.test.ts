import { defined, nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type BusEvent } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { githubAccount, giteaAccount, type Connection } from "../../src/domain/account.ts";
import { giteaFix } from "../../src/domain/fixes.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import {
  FakeGhCli,
  FakeGiteaProbe,
  FakeGithubScopes,
  FakeTeaLogins,
  InMemoryConnectionRepository,
  recordingLogger,
} from "../testing.ts";
import { createScopeCheck } from "../../src/services/scope-check.ts";
import { createTokenSource } from "../../src/services/token-source.ts";

const at = new Date("2026-12-07T00:00:00Z");
const bob: Connection = { ...githubAccount({ host: "github.com", user: "bob" }), connectedAt: at };
const work = (url = "https://git.example:3000"): Connection => ({
  ...defined(giteaAccount({ name: "work", url, user: "dana", token: "" })),
  connectedAt: at,
});

function changedKeys(events: readonly BusEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "forge.connection-changed" ? [e.payload.connectionKey] : [],
  );
}

function setup() {
  const gh = new FakeGhCli();
  const tea = new FakeTeaLogins();
  const githubScopes = new FakeGithubScopes();
  const giteaProbe = new FakeGiteaProbe();
  const clock = new ManualClock(at);
  const { logger, records } = recordingLogger();
  const tokens = createTokenSource({ gh, tea, clock, logger, knownTokens: createKnownTokens() });
  const repo = new InMemoryConnectionRepository();
  const bus = new InMemoryEventBus();
  const ids = new SequentialIdGenerator();
  const scopeCheck = createScopeCheck({
    tokens,
    githubScopes,
    giteaProbe,
    logger,
    repo,
    clock,
    bus,
    ids,
  });
  gh.setToken("github.com", "bob", "tok-bob-1");
  tea.set([{ name: "work", url: "https://git.example:3000", user: "dana", token: "tok-dana" }]);
  return { gh, tea, githubScopes, giteaProbe, clock, records, tokens, scopeCheck, repo, bus };
}

describe("scope check (GitHub)", () => {
  test("All scopes granted", async () => {
    const { githubScopes, scopeCheck } = setup();
    githubScopes.set("github.com", ok(["repo", "read:org", "gist"]));
    expect(await scopeCheck.check(bob)).toEqual(ok({ status: "ok" }));
    expect(githubScopes.calls).toEqual([["github.com", "tok-bob-1"]]);
  });

  test("Missing scope yields the exact command", async () => {
    const { githubScopes, scopeCheck } = setup();
    githubScopes.set("github.com", ok(["repo"]));
    expect(await scopeCheck.check(bob)).toEqual(
      ok({
        status: "missing",
        missing: ["read:org"],
        fix: { kind: "command", command: "gh auth refresh -h github.com -u bob -s read:org" },
      }),
    );
  });

  test("Workflow scope only when asked", async () => {
    const { githubScopes, scopeCheck } = setup();
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    expect(await scopeCheck.check(bob)).toEqual(ok({ status: "ok" }));
    expect(await scopeCheck.check(bob, { workflow: false })).toEqual(ok({ status: "ok" }));
    const r = await scopeCheck.check(bob, { workflow: true });
    expect(r.ok && r.value.status === "missing" && r.value.missing).toEqual(["workflow"]);
  });

  test("Several missing scopes in one command", async () => {
    const { githubScopes, scopeCheck } = setup();
    githubScopes.set("github.com", ok([]));
    const r = await scopeCheck.check(bob, { workflow: true });
    expect(r.ok && r.value.status === "missing" && r.value.fix).toEqual({
      kind: "command",
      command: "gh auth refresh -h github.com -u bob -s repo,read:org,workflow",
    });
  });

  test("Broader org scope satisfies read:org", async () => {
    const { githubScopes, scopeCheck } = setup();
    githubScopes.set("github.com", ok(["repo", "admin:org"]));
    expect(await scopeCheck.check(bob)).toEqual(ok({ status: "ok" }));
  });

  test("Fine-grained token", async () => {
    const { githubScopes, scopeCheck } = setup();
    githubScopes.set("github.com", ok(undefined));
    const r = await scopeCheck.check(bob);
    expect(r.ok && r.value.status).toBe("unknown");
  });

  test("Check reads a fresh token", async () => {
    const { gh, clock, tokens, githubScopes, scopeCheck } = setup();
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    await tokens.token(bob);
    clock.advance(60_000);
    gh.setToken("github.com", "bob", "tok-bob-2");
    await scopeCheck.check(bob);
    expect(gh.calls.filter((c) => c[0] === "readToken")).toHaveLength(2);
    expect(githubScopes.calls.at(-1)).toEqual(["github.com", "tok-bob-2"]);
    const later = await tokens.token(bob);
    expect(later.ok && later.value).toBe("tok-bob-2");
  });
});

describe("scope check (Gitea)", () => {
  test("Missing write:issue yields new-token instructions", async () => {
    const { giteaProbe, scopeCheck } = setup();
    giteaProbe.set("https://git.example:3000", ok(["write:issue"]));
    expect(await scopeCheck.check(work())).toEqual(
      ok({ status: "missing", missing: ["write:issue"], fix: giteaFix(work()) }),
    );
    expect(giteaProbe.calls).toEqual([["https://git.example:3000", "tok-dana"]]);
  });

  test("all granted is ok", async () => {
    const { scopeCheck } = setup();
    expect(await scopeCheck.check(work())).toEqual(ok({ status: "ok" }));
  });

  test("an http:// base URL logs one warning with the ref and still checks", async () => {
    const { tea, giteaProbe, records, scopeCheck } = setup();
    tea.set([{ name: "work", url: "http://git.local", user: "dana", token: "tok-dana" }]);
    const c = work("http://git.local");
    expect(await scopeCheck.check(c)).toEqual(ok({ status: "ok" }));
    expect(giteaProbe.calls).toHaveLength(1);
    const warns = records.filter((r) => r.level === "warn");
    expect(warns).toHaveLength(1);
    expect(JSON.stringify(warns[0])).toContain(c.ref);
    expect(JSON.stringify(records)).not.toContain("tok-dana");
  });
});

describe("scope check failures", () => {
  for (const code of ["unauthorized", "rate-limited", "unavailable"] as const) {
    test(`propagates ${code}`, async () => {
      const { githubScopes, giteaProbe, scopeCheck } = setup();
      githubScopes.set("github.com", err(domainError(code, "x")));
      giteaProbe.set("https://git.example:3000", err(domainError(code, "x")));
      const a = await scopeCheck.check(bob);
      const b = await scopeCheck.check(work());
      expect(!a.ok && a.error.code).toBe(code);
      expect(!b.ok && b.error.code).toBe(code);
    });
  }

  test("token read failure propagates", async () => {
    const { gh, scopeCheck } = setup();
    gh.failToken("github.com", "bob", "unauthorized");
    const r = await scopeCheck.check(bob);
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });

  test("Logs hold no token", async () => {
    const { githubScopes, records, scopeCheck } = setup();
    githubScopes.set("github.com", ok(["repo"]));
    await scopeCheck.check(bob);
    expect(JSON.stringify(records)).not.toContain("tok-bob");
  });
});

const stored = async (repo: InMemoryConnectionRepository) =>
  (await repo.list()).map((c) => c.scope);

describe("stored report and event", () => {
  test("Check stores the report", async () => {
    const { githubScopes, repo, clock, scopeCheck } = setup();
    await repo.add(bob);
    githubScopes.set("github.com", ok(["repo"]));
    clock.advance(5_000);
    await scopeCheck.check(bob);
    expect(await stored(repo)).toEqual([
      {
        report: {
          status: "missing",
          missing: ["read:org"],
          fix: { kind: "command", command: "gh auth refresh -h github.com -u bob -s read:org" },
        },
        checkedAt: new Date(at.getTime() + 5_000),
      },
    ]);
  });

  test("Newer report replaces the older", async () => {
    const { githubScopes, repo, clock, scopeCheck } = setup();
    await repo.add(bob);
    githubScopes.set("github.com", ok(["repo"]));
    await scopeCheck.check(bob);
    expect((await stored(repo))[0]?.report.status).toBe("missing");
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    clock.advance(1_000);
    await scopeCheck.check(bob);
    const [scope] = await stored(repo);
    expect(scope?.report).toEqual({ status: "ok" });
    expect(scope?.checkedAt).toEqual(new Date(at.getTime() + 1_000));
  });

  test("Failed check keeps the last report", async () => {
    const { githubScopes, repo, bus, clock, scopeCheck } = setup();
    await repo.add(bob);
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    await scopeCheck.check(bob);
    githubScopes.set("github.com", err(domainError("unavailable", "x")));
    clock.advance(9_000);
    const failed = await scopeCheck.check(bob);
    expect(!failed.ok && failed.error.code).toBe("unavailable");
    expect(await stored(repo)).toEqual([{ report: { status: "ok" }, checkedAt: at }]);
    expect(bus.published).toHaveLength(1);
  });

  test("Failed check publishes nothing", async () => {
    const { gh, repo, bus, scopeCheck } = setup();
    await repo.add(bob);
    gh.failToken("github.com", "bob", "unavailable");
    const r = await scopeCheck.check(bob);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(bus.published).toEqual([]);
    expect(await stored(repo)).toEqual([undefined]);
  });

  test("Stored report publishes", async () => {
    const { githubScopes, repo, bus, scopeCheck } = setup();
    await repo.add(bob);
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    const seen: unknown[] = [];
    bus.subscribe("forge.connection-changed", async () => {
      seen.push((await stored(repo))[0]?.report);
    });
    await scopeCheck.check(bob);
    expect(bus.published).toEqual([
      {
        id: idOf("event", "event-1"),
        type: "forge.connection-changed",
        occurredAt: at,
        payload: { connectionKey: bob.ref },
      },
    ]);
    expect(seen).toEqual([{ status: "ok" }]);
  });

  test("Failing handler", async () => {
    const { githubScopes, repo, bus, records, scopeCheck } = setup();
    await repo.add(bob);
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    bus.subscribe("forge.connection-changed", () => {
      throw new Error("boom");
    });
    expect(await scopeCheck.check(bob)).toEqual(ok({ status: "ok" }));
    expect(records.some((r) => r.level === "warn" && r.msg === "event handler failed")).toBe(true);
  });

  test("Unknown connection", async () => {
    const { githubScopes, repo, bus, scopeCheck } = setup();
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    expect(await scopeCheck.check(bob)).toEqual(ok({ status: "ok" }));
    expect(await repo.list()).toEqual([]);
    expect(bus.published).toEqual([]);
  });

  test("Stored report holds no token", async () => {
    const { githubScopes, repo, records, scopeCheck } = setup();
    await repo.add(bob);
    githubScopes.set("github.com", ok(["repo"]));
    await scopeCheck.check(bob);
    // Row-level column check lives in the connection-repository tests.
    expect(JSON.stringify(await repo.list())).not.toContain("tok-bob");
    expect(JSON.stringify(records)).not.toContain("tok-bob");
  });
});

describe("check all", () => {
  const users = ["u1", "u2", "u3", "u4", "u5"];
  const many = users.map((user): Connection => ({
    ...githubAccount({ host: "github.com", user }),
    connectedAt: at,
  }));
  function setupMany() {
    const s = setup();
    for (const u of users) s.gh.setToken("github.com", u, `tok-${u}`);
    s.githubScopes.set("github.com", ok(["repo", "read:org"]));
    return s;
  }
  const tick = () => new Promise((r) => setTimeout(r, 5));

  test("Bounded concurrency", async () => {
    const { repo, githubScopes, scopeCheck } = setupMany();
    for (const c of many) await repo.add(c);
    let inFlight = 0;
    let peak = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = githubScopes.read.bind(githubScopes);
    githubScopes.read = async (host, token) => {
      peak = Math.max(peak, ++inFlight);
      await gate;
      inFlight--;
      return read(host, token);
    };
    const done = scopeCheck.checkAll(many);
    for (let i = 0; i < 5; i++) await tick();
    expect(inFlight).toBe(4);
    expect(peak).toBe(4);
    release();
    const outcomes = await done;
    expect(peak).toBe(4);
    expect(githubScopes.calls).toHaveLength(5);
    expect(outcomes.map((o) => o.ref)).toEqual(many.map((c) => c.ref));
    expect((await stored(repo)).filter((x) => x !== undefined)).toHaveLength(5);
  });

  test("One failure does not stop the others", async () => {
    const { gh, repo, bus, scopeCheck } = setupMany();
    const three = many.slice(0, 3);
    for (const c of three) await repo.add(c);
    gh.failToken("github.com", "u2", "unauthorized");
    const outcomes = await scopeCheck.checkAll(three);
    expect(outcomes.map((o) => o.result.ok)).toEqual([true, false, true]);
    expect(outcomes.map((o) => o.ref)).toEqual(three.map((c) => c.ref));
    expect((await stored(repo)).map((x) => x !== undefined)).toEqual([true, false, true]);
    const second = nth(outcomes, 1).result;
    expect(!second.ok && second.error.code).toBe("unauthorized");
    const keys = changedKeys(bus.published);
    expect(keys).toHaveLength(2);
    expect(keys.toSorted()).toEqual([nth(three, 0).ref, nth(three, 2).ref].toSorted());
  });

  test("Empty list", async () => {
    const { gh, scopeCheck } = setupMany();
    expect(await scopeCheck.checkAll([])).toEqual([]);
    expect(gh.calls).toEqual([]);
  });

  test("Check all publishes per report", async () => {
    const { repo, bus, scopeCheck } = setupMany();
    for (const c of many) await repo.add(c);
    await scopeCheck.checkAll(many);
    const keys = changedKeys(bus.published);
    expect(keys.toSorted()).toEqual(many.map((c) => c.ref).toSorted());
  });

  test("A thrown error is isolated to its item", async () => {
    const { repo, bus, records, scopeCheck, githubScopes } = setupMany();
    const three = many.slice(0, 3);
    for (const c of three) await repo.add(c);
    const save = repo.saveReport.bind(repo);
    repo.saveReport = async (ref, report, checkedAt) => {
      if (ref === nth(three, 1).ref) throw new Error("db down tok-u2");
      return save(ref, report, checkedAt);
    };
    githubScopes.set("github.com", ok(["repo", "read:org"]));
    const outcomes = await scopeCheck.checkAll(three);
    expect(outcomes.map((o) => o.ref)).toEqual(three.map((c) => c.ref));
    expect(outcomes.map((o) => o.result.ok)).toEqual([true, false, true]);
    const second = nth(outcomes, 1).result;
    expect(!second.ok && second.error.code).toBe("unavailable");
    expect((await stored(repo)).map((x) => x !== undefined)).toEqual([true, false, true]);
    expect(bus.published).toHaveLength(2);
    expect(records.some((r) => r.level === "error")).toBe(true);
    expect(JSON.stringify(records)).not.toContain("tok-u");
  });
});
