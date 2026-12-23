import { describe, expect, test } from "bun:test";
import { githubAccount } from "../src/domain/account.ts";
import {
  FakeGhCli,
  FakeGiteaProbe,
  FakeGithubScopes,
  FakeTeaLogins,
  InMemoryConnectionRepository,
  fakeForgeAdapters,
  recordingLogger,
} from "./testing.ts";

describe("FakeGhCli", () => {
  test("lists accounts and reads tokens independent of active", async () => {
    const gh = new FakeGhCli();
    gh.setAccounts([
      { host: "github.com", user: "bob" },
      { host: "github.com", user: "amy" },
    ]);
    gh.setToken("github.com", "bob", "tb");
    gh.setToken("github.com", "amy", "ta");
    gh.setActive("github.com", "amy");
    const r = await gh.readToken("github.com", "bob");
    expect(r).toEqual({ ok: true, value: "tb" });
    const l = await gh.listAccounts();
    expect(l.ok && l.value.length).toBe(2);
    expect(gh.calls).toEqual([["readToken", "github.com", "bob"], ["listAccounts"]]);
  });
  test("failures", async () => {
    const gh = new FakeGhCli();
    gh.failList("unavailable");
    gh.setToken("h", "u", "t");
    gh.failToken("h", "u", "unauthorized");
    const l = await gh.listAccounts();
    expect(!l.ok && l.error.code).toBe("unavailable");
    const t = await gh.readToken("h", "u");
    expect(!t.ok && t.error.code).toBe("unauthorized");
  });
  test("missing token is not-found", async () => {
    const t = await new FakeGhCli().readToken("h", "u");
    expect(!t.ok && t.error.code).toBe("not-found");
  });
  test("hold lets a pending read be observed", async () => {
    const gh = new FakeGhCli();
    gh.setToken("h", "u", "t");
    const release = gh.hold();
    let done = false;
    const p = gh.readToken("h", "u").then((r) => {
      done = true;
      return r;
    });
    await Promise.resolve();
    expect(gh.calls).toEqual([["readToken", "h", "u"]]);
    expect(done).toBe(false);
    release();
    expect((await p).ok).toBe(true);
  });
});

describe("other fakes", () => {
  test("tea logins", async () => {
    const t = new FakeTeaLogins();
    expect(await t.list()).toEqual([]);
    t.set([{ name: "n", url: "u", user: "", token: "" }]);
    expect((await t.list()).length).toBe(1);
  });
  test("github scopes and gitea probe record calls", async () => {
    const s = new FakeGithubScopes();
    s.set("github.com", { ok: true, value: ["repo"] });
    expect(await s.read("github.com", "t")).toEqual({ ok: true, value: ["repo"] });
    expect(s.calls).toEqual([["github.com", "t"]]);
    const p = new FakeGiteaProbe();
    p.set("https://h", { ok: true, value: ["write:issue"] });
    expect(await p.run("https://h", "t")).toEqual({ ok: true, value: ["write:issue"] });
    expect(p.calls).toEqual([["https://h", "t"]]);
  });
  test("InMemoryConnectionRepository keeps first connectedAt", async () => {
    const repo = new InMemoryConnectionRepository();
    const a = githubAccount({ host: "github.com", user: "bob" });
    await repo.add({ ...a, connectedAt: new Date(1) });
    await repo.add({ ...a, connectedAt: new Date(2) });
    expect((await repo.get(a.ref))?.connectedAt).toEqual(new Date(1));
    expect((await repo.list()).length).toBe(1);
    expect(await repo.get("x")).toBeUndefined();
  });
  test("recordingLogger collects children", () => {
    const { logger, records } = recordingLogger();
    logger.info("a");
    logger.child({ c: 1 }).warn("b", { d: 2 });
    expect(records).toEqual([
      { level: "info", msg: "a", fields: {} },
      { level: "warn", msg: "b", fields: { c: 1, d: 2 } },
    ]);
  });
  test("fakeForgeAdapters returns fresh fakes", () => {
    const a = fakeForgeAdapters();
    const b = fakeForgeAdapters();
    expect(a.gh).not.toBe(b.gh);
    a.knownTokens.add("x");
    expect(b.knownTokens.list()).toEqual([]);
  });
});
