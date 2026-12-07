import { describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import { githubAccount, giteaAccount, type Connection } from "../domain/account.ts";
import { giteaFix } from "../domain/fixes.ts";
import { createKnownTokens } from "../domain/known-tokens.ts";
import {
  FakeGhCli,
  FakeGiteaProbe,
  FakeGithubScopes,
  FakeTeaLogins,
  recordingLogger,
} from "../testing.ts";
import { createScopeCheck } from "./scope-check.ts";
import { createTokenSource } from "./token-source.ts";

const at = new Date("2026-12-07T00:00:00Z");
const bob: Connection = { ...githubAccount({ host: "github.com", user: "bob" }), connectedAt: at };
const work = (url = "https://git.example:3000"): Connection => ({
  ...giteaAccount({ name: "work", url, user: "dana", token: "" })!,
  connectedAt: at,
});

function setup() {
  const gh = new FakeGhCli();
  const tea = new FakeTeaLogins();
  const githubScopes = new FakeGithubScopes();
  const giteaProbe = new FakeGiteaProbe();
  const clock = new ManualClock(at);
  const { logger, records } = recordingLogger();
  const tokens = createTokenSource({ gh, tea, clock, logger, knownTokens: createKnownTokens() });
  const scopeCheck = createScopeCheck({ tokens, githubScopes, giteaProbe, logger });
  gh.setToken("github.com", "bob", "tok-bob-1");
  tea.set([{ name: "work", url: "https://git.example:3000", user: "dana", token: "tok-dana" }]);
  return { gh, tea, githubScopes, giteaProbe, clock, records, tokens, scopeCheck };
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
