import { describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  isRecord,
  type CloneOptions,
  type GitAuth,
  type Result,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { recordingLogger, recordingTracer, type LogEntry } from "../support/recording.ts";
import { RepoWorkspace, type RepoWorkspaceDeps } from "../../src/workspace/repo-workspace.ts";
import type { ChangeRef, RepoRef, UnitRef } from "../../src/workspace/refs.ts";

const URL_ = "https://h/acme/app";
const AUTH: GitAuth = { username: "u", token: "secret-token" };
const GUARD = "disabled://agents-cannot-push";
const REPO: RepoRef = { root: "/p", owner: "acme", repo: "app" };
const CLONE = "/p/acme/app";
const change = (name = "add-login"): ChangeRef => ({ ...REPO, change: name });
const unit = (name = "form", c = "add-login"): UnitRef => ({ ...REPO, change: c, unit: name });

function setup(logger = noopLogger, tracer = noopTracer) {
  const git = new InMemoryGit();
  git.createRemote(URL_, { "README.md": "x" }, AUTH);
  const ws = new RepoWorkspace({ git, logger, tracer, schemes: ["https:"] });
  return { git, ws };
}

function must<T, E extends { code: string; message: string }>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r.value;
}

function code(r: Result<unknown, { code: string }>): string {
  return r.ok ? "ok" : r.error.code;
}

async function opened() {
  const s = setup();
  must(await s.ws.openProject(REPO, { url: URL_, auth: AUTH }));
  return s;
}

async function withUnit(name = "form") {
  const s = await opened();
  must(await s.ws.openChange(change(), { from: "main" }));
  const u = must(await s.ws.openUnit(unit(name)));
  return { ...s, unitPath: u.path };
}

describe("RepoWorkspace", () => {
  test("service is built from ports", async () => {
    const { git, ws } = await withUnit();
    await git.writeFile(`${CLONE}/.worktrees/add-login--form`, "form.ts", "f");
    must(await git.commitAll(`${CLONE}/.worktrees/add-login--form`, { message: "form" }));
    must(await ws.mergeUnit(unit()));
    must(await ws.removeUnit(unit()));
    must(await ws.removeChange(change(), { force: true }));
    must(await ws.fastForwardMain(REPO, { branch: "main", auth: AUTH }));
    must(await ws.openChange(change("other"), { from: "main" }));
    must(await ws.push(REPO, { branch: "livespec/other", auth: AUTH }));
    must(await ws.excludeSkillLinks(REPO, [".agents/skills/"]));
  });

  test("clone path from owner and repository", async () => {
    const { git, ws } = setup();
    const clone = must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    expect(clone.path).toBe(CLONE);
    expect(clone.reused).toBe(false);
    expect(must(await git.status(CLONE)).branch).toBe("main");
  });

  test("path escape is refused", async () => {
    const { git, ws } = setup();
    for (const ref of [
      { ...REPO, owner: ".." },
      { ...REPO, repo: "a/b" },
    ]) {
      expect(code(await ws.openProject(ref, { url: URL_ }))).toBe("invalid-name");
    }
    expect((await git.status("/p/../app")).ok).toBe(false);
  });

  test("url with credentials is refused", async () => {
    const { git, ws } = setup();
    const r = await ws.openProject(REPO, { url: "https://user:token@h/acme/app" });
    expect(code(r)).toBe("invalid-name");
    expect((await git.status(CLONE)).ok).toBe(false);
  });

  test("scheme outside the allowed set is refused", async () => {
    const { git, ws } = setup();
    for (const url of ["ssh://h/acme/app.git", "file:///srv/acme/app.git"]) {
      expect(code(await ws.openProject(REPO, { url }))).toBe("invalid-name");
    }
    expect((await git.status(CLONE)).ok).toBe(false);
  });

  test("same origin is reused", async () => {
    const { ws } = setup();
    const first = must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    const second = must(await ws.openProject(REPO, { url: `${URL_}.git`, auth: AUTH }));
    expect(second).toEqual({ path: first.path, head: first.head, reused: true });
  });

  test("different origin is refused", async () => {
    const { git, ws } = setup();
    git.createRemote("https://h/acme/other", { a: "1" });
    must(await ws.openProject(REPO, { url: "https://h/acme/other" }));
    const r = await ws.openProject(REPO, { url: URL_, auth: AUTH });
    expect(code(r)).toBe("origin-mismatch");
    expect(must(await git.getConfig(CLONE, "remote.origin.url"))).toBe("https://h/acme/other");
  });

  test("guard is set on clone and reuse", async () => {
    const { git, ws } = setup();
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    expect(must(await git.getConfig(CLONE, "remote.origin.pushurl"))).toBe(GUARD);
    must(await git.setConfig(CLONE, "remote.origin.pushurl", "x"));
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    expect(must(await git.getConfig(CLONE, "remote.origin.pushurl"))).toBe(GUARD);
    expect(await git.readExcludes(CLONE)).toEqual([".worktrees/"]);
  });

  test("invalid unit name", async () => {
    const { ws } = await opened();
    expect(code(await ws.openUnit(unit("Form")))).toBe("invalid-name");
  });

  test("invalid change name", async () => {
    const { ws } = await opened();
    for (const name of ["Add_Login", "add--login", "a".repeat(42)]) {
      expect(code(await ws.openChange(change(name), { from: "main" }))).toBe("invalid-name");
    }
  });

  test("new change worktree", async () => {
    const { git, ws } = await opened();
    const wt = must(await ws.openChange(change(), { from: "main" }));
    expect(wt.path).toBe(`${CLONE}/.worktrees/add-login`);
    expect(wt.branch).toBe("livespec/add-login");
    expect(wt.head).toBe(must(await git.resolveRef(CLONE, "main")));
    expect(must(await git.status(wt.path)).clean).toBe(true);
  });

  test("reopening returns the existing worktree", async () => {
    const { git, ws } = await opened();
    const wt = must(await ws.openChange(change(), { from: "main" }));
    await git.writeFile(wt.path, "a.ts", "a");
    const commit = must(await git.commitAll(wt.path, { message: "a" }));
    const again = must(await ws.openChange(change(), { from: "main" }));
    expect(again).toEqual({ path: wt.path, branch: "livespec/add-login", head: commit.sha });
  });

  test("orphan change branch is refused", async () => {
    const { git, ws } = await opened();
    const wt = must(await ws.openChange(change(), { from: "main" }));
    must(await git.removeWorktree(CLONE, wt.path));
    expect(code(await ws.openChange(change(), { from: "main" }))).toBe("exists");
    expect(must(await git.listWorktrees(CLONE)).length).toBe(1);
  });

  test("unit branches from the change", async () => {
    const { git, ws } = await opened();
    const c = must(await ws.openChange(change(), { from: "main" }));
    await git.writeFile(c.path, "a.ts", "a");
    const commit = must(await git.commitAll(c.path, { message: "a" }));
    const u = must(await ws.openUnit(unit()));
    expect(u).toEqual({
      path: `${CLONE}/.worktrees/add-login--form`,
      branch: "livespec/add-login--form",
      head: commit.sha,
    });
    expect(must(await ws.openUnit(unit()))).toEqual(u);
  });

  test("unit of an unknown change", async () => {
    const { ws } = await opened();
    expect(code(await ws.openUnit(unit()))).toBe("not-found");
  });

  test("clean unit merge", async () => {
    const { git, ws, unitPath } = await withUnit();
    const changeDir = `${CLONE}/.worktrees/add-login`;
    const before = must(await git.resolveRef(changeDir, "HEAD"));
    await git.writeFile(unitPath, "form.ts", "f");
    const unitHead = must(await git.commitAll(unitPath, { message: "form" })).sha;
    const { sha } = must(await ws.mergeUnit(unit()));
    const info = must(await git.readCommit(changeDir, sha));
    expect(info.message).toBe("Merge unit add-login--form");
    expect(info.parents).toEqual([before, unitHead]);
    expect(await git.readFile(changeDir, "form.ts")).toBe("f");
  });

  test("conflict is reported, not resolved", async () => {
    const { git, ws } = await withUnit("a");
    const b = must(await ws.openUnit(unit("b")));
    const a = `${CLONE}/.worktrees/add-login--a`;
    await git.writeFile(a, "x.ts", "1");
    must(await git.commitAll(a, { message: "a" }));
    await git.writeFile(b.path, "x.ts", "2");
    must(await git.commitAll(b.path, { message: "b" }));
    const merged = must(await ws.mergeUnit(unit("a"))).sha;
    const r = await ws.mergeUnit(unit("b"));
    expect(code(r)).toBe("conflict");
    expect(!r.ok && r.error.details?.["paths"]).toContain("x.ts");
    const changeDir = `${CLONE}/.worktrees/add-login`;
    expect(must(await git.status(changeDir))).toMatchObject({ head: merged, clean: true });
  });

  test("dirty unit is refused", async () => {
    const { git, ws, unitPath } = await withUnit();
    const changeDir = `${CLONE}/.worktrees/add-login`;
    const before = must(await git.resolveRef(changeDir, "HEAD"));
    await git.writeFile(unitPath, "wip.ts", "w");
    expect(code(await ws.mergeUnit(unit()))).toBe("dirty");
    expect(must(await git.resolveRef(changeDir, "HEAD"))).toBe(before);
  });

  test("unit cleanup", async () => {
    const { git, ws } = await withUnit();
    must(await ws.removeUnit(unit()));
    const paths = must(await git.listWorktrees(CLONE)).map((w) => w.path);
    expect(paths).not.toContain(`${CLONE}/.worktrees/add-login--form`);
    expect((await git.resolveRef(CLONE, "livespec/add-login--form")).ok).toBe(false);
  });

  test("change cleanup removes its units", async () => {
    const { git, ws } = await withUnit();
    must(await ws.removeChange(change(), { force: true }));
    expect(must(await git.listWorktrees(CLONE)).length).toBe(1);
    for (const b of ["livespec/add-login", "livespec/add-login--form"]) {
      expect((await git.resolveRef(CLONE, b)).ok).toBe(false);
    }
  });

  test("dirty cleanup needs force", async () => {
    const { git, ws, unitPath } = await withUnit();
    await git.writeFile(unitPath, "wip.ts", "w");
    expect(code(await ws.removeUnit(unit()))).toBe("dirty");
    expect(must(await git.listWorktrees(CLONE)).length).toBe(3);
    expect((await git.resolveRef(CLONE, "livespec/add-login--form")).ok).toBe(true);
    must(await ws.removeUnit(unit(), { force: true }));
  });

  test("dirty unit blocks change cleanup", async () => {
    const { git, ws, unitPath } = await withUnit();
    await git.writeFile(unitPath, "wip.ts", "w");
    expect(code(await ws.removeChange(change()))).toBe("dirty");
    expect(must(await git.listWorktrees(CLONE)).length).toBe(3);
    expect((await git.resolveRef(CLONE, "livespec/add-login")).ok).toBe(true);
  });

  test("an unreadable worktree status refuses the cleanup and removes nothing", async () => {
    const { git, ws } = await withUnit();
    git.status = async () => err(domainError("failed", "unreadable"));
    expect(await ws.removeChange(change())).toMatchObject({
      ok: false,
      error: {
        code: "dirty",
        message: expect.stringContaining("unreadable"),
        details: { statusCode: "failed" },
      },
    });
    expect(must(await git.listWorktrees(CLONE)).length).toBe(3);
    expect((await git.resolveRef(CLONE, "livespec/add-login--form")).ok).toBe(true);
  });

  test("an unreadable worktree status is a warning with its code and no message", async () => {
    const logger = recordingLogger();
    const { git, ws } = setup(logger);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    must(await ws.openChange(change(), { from: "main" }));
    git.status = async () => err(domainError("failed", "unreadable /p/acme/app"));
    expect(code(await ws.removeChange(change()))).toBe("dirty");
    const warns = logger.entries.filter((e) => e.level === "warn");
    expect(warns.map((e) => e.fields)).toEqual([
      { owner: "acme", repo: "app", change: "add-login", code: "dirty", statusCode: "failed" },
    ]);
    expect(JSON.stringify(logger.entries)).not.toContain("unreadable");
  });

  test("a worktree with uncommitted changes is no warning", async () => {
    const logger = recordingLogger();
    const { git, ws } = setup(logger);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    const wt = must(await ws.openChange(change(), { from: "main" }));
    await git.writeFile(wt.path, "wip.ts", "w");
    expect(code(await ws.removeChange(change()))).toBe("dirty");
    expect(logger.entries.filter((e) => e.level === "warn")).toEqual([]);
  });

  test("clean worktrees are removed without force", async () => {
    const { git, ws } = await withUnit();
    const forced: unknown[] = [];
    const remove = git.removeWorktree.bind(git);
    git.removeWorktree = (repo, path, opts) => {
      forced.push(opts?.force);
      return remove(repo, path, opts);
    };
    must(await ws.removeChange(change()));
    expect(forced).toEqual([false, false]);
  });

  test("unit cleanup deletes a leftover branch", async () => {
    const { git, ws } = await withUnit();
    must(await git.removeWorktree(CLONE, `${CLONE}/.worktrees/add-login--form`));
    must(await ws.removeUnit(unit()));
    expect((await git.resolveRef(CLONE, "livespec/add-login--form")).ok).toBe(false);
  });

  test("change cleanup deletes a leftover branch", async () => {
    const { git, ws } = await withUnit();
    must(await git.removeWorktree(CLONE, `${CLONE}/.worktrees/add-login`, { force: true }));
    must(await ws.removeChange(change(), { force: true }));
    expect((await git.resolveRef(CLONE, "livespec/add-login")).ok).toBe(false);
    expect((await git.resolveRef(CLONE, "livespec/add-login--form")).ok).toBe(false);
  });

  test("cleanup is repeatable", async () => {
    const { ws } = await withUnit();
    must(await ws.removeUnit(unit()));
    must(await ws.removeUnit(unit()));
    must(await ws.removeChange(change()));
    must(await ws.removeChange(change()));
  });

  test("main clone follows the remote after a merge", async () => {
    const { git, ws } = await opened();
    const scratch = "/scratch";
    must(await git.clone(URL_, scratch, AUTH));
    await git.writeFile(scratch, "new.txt", "n");
    const sha = must(await git.commitAll(scratch, { message: "n" })).sha;
    must(await git.push(scratch, { url: URL_, branch: "main", auth: AUTH }));
    expect(must(await ws.fastForwardMain(REPO, { branch: "main", auth: AUTH }))).toBe(sha);
    const wt = must(await ws.openChange(change(), { from: "main" }));
    expect(wt.head).toBe(sha);
  });

  test("diverged main clone is refused", async () => {
    const { git, ws } = await opened();
    const scratch = "/scratch";
    must(await git.clone(URL_, scratch, AUTH));
    await git.writeFile(scratch, "r.txt", "r");
    must(await git.commitAll(scratch, { message: "r" }));
    must(await git.push(scratch, { url: URL_, branch: "main", auth: AUTH }));
    await git.writeFile(CLONE, "l.txt", "l");
    const head = must(await git.commitAll(CLONE, { message: "l" })).sha;
    expect(code(await ws.fastForwardMain(REPO, { branch: "main", auth: AUTH }))).toBe(
      "not-fast-forward",
    );
    expect(must(await git.resolveRef(CLONE, "HEAD"))).toBe(head);
  });

  test("main clone on another branch fails", async () => {
    const { ws } = await opened();
    expect(code(await ws.fastForwardMain(REPO, { branch: "develop", auth: AUTH }))).toBe("failed");
  });

  test("failed outcomes of interest log at warn without auth", async () => {
    const logger = recordingLogger();
    const git = new InMemoryGit();
    git.createRemote(URL_, { "README.md": "x" }, AUTH);
    const ws = new RepoWorkspace({ git, logger, tracer: noopTracer, schemes: ["https:"] });
    const bad = await ws.openProject(REPO, { url: URL_, auth: { username: "u", token: "nope" } });
    expect(code(bad)).toBe("unauthorized");
    const warn = logger.entries.find((e) => e.level === "warn");
    expect(warn?.fields).toMatchObject({ code: "unauthorized" });
    expect(JSON.stringify(logger.entries)).not.toContain("nope");
  });

  test("a rewritten origin is refused before any credentialed call", async () => {
    const { git, ws } = await opened();
    must(await ws.openChange(change(), { from: "main" }));
    must(await git.setConfig(CLONE, "remote.origin.url", "ssh://evil.example/x.git"));
    expect(code(await ws.push(REPO, { branch: "livespec/add-login", auth: AUTH }))).toBe(
      "invalid-name",
    );
    expect(code(await ws.fastForwardMain(REPO, { branch: "main", auth: AUTH }))).toBe(
      "invalid-name",
    );
    must(await git.setConfig(CLONE, "remote.origin.url", URL_));
    must(await ws.fastForwardMain(REPO, { branch: "main", auth: AUTH }));
  });

  test("a fetch of the main clone waits for the operation that runs on it", async () => {
    const { git, ws } = await opened();
    const order: string[] = [];
    const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
    const fetch = git.fetch.bind(git);
    let calls = 0;
    git.fetch = async (...of) => {
      const call = ++calls;
      order.push(`start ${call}`);
      if (call === 1) await held;
      const done = await fetch(...of);
      order.push(`end ${call}`);
      return done;
    };
    const forward = ws.fastForwardMain(REPO, { branch: "main", auth: AUTH });
    const fetched = ws.fetchMain(REPO, { auth: AUTH });
    letGo();
    must(await forward);
    must(await fetched);
    expect(order).toEqual(["start 1", "end 1", "start 2", "end 2"]);
  });

  test("a fetch for a repository name that is a path is refused", async () => {
    const { ws } = await opened();
    expect(code(await ws.fetchMain({ ...REPO, repo: "../x" }, { auth: AUTH }))).toBe(
      "invalid-name",
    );
  });

  test("integration branch cannot be pushed", async () => {
    const { ws } = await opened();
    for (const branch of ["main", "livespec/x:main"]) {
      expect(code(await ws.push(REPO, { branch, auth: AUTH }))).toBe("push-refused");
    }
  });

  test("excludes are not duplicated", async () => {
    const { git, ws } = await opened();
    must(await ws.excludeSkillLinks(REPO, [".agents/skills/"]));
    must(await ws.excludeSkillLinks(REPO, [".agents/skills/"]));
    expect(await git.readExcludes(CLONE)).toEqual([".worktrees/", ".agents/skills/"]);
  });

  test("conflict is logged", async () => {
    const logger = recordingLogger();
    const { git, ws } = setup(logger);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    must(await ws.openChange(change(), { from: "main" }));
    for (const n of ["a", "b"]) {
      const u = must(await ws.openUnit(unit(n)));
      await git.writeFile(u.path, "x.ts", n);
      must(await git.commitAll(u.path, { message: n }));
    }
    must(await ws.mergeUnit(unit("a")));
    await ws.mergeUnit(unit("b"));
    const warns = logger.entries.filter((e) => e.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toMatchObject({ change: "add-login", unit: "b", paths: ["x.ts"] });
  });

  test("failed fast-forward is logged", async () => {
    const logger = recordingLogger();
    const { git, ws } = setup(logger);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    must(await git.clone(URL_, "/scratch", AUTH));
    await git.writeFile("/scratch", "r.txt", "r");
    must(await git.commitAll("/scratch", { message: "r" }));
    must(await git.push("/scratch", { url: URL_, branch: "main", auth: AUTH }));
    await git.writeFile(CLONE, "l.txt", "l");
    must(await git.commitAll(CLONE, { message: "l" }));
    await ws.fastForwardMain(REPO, { branch: "main", auth: AUTH });
    const errors = logger.entries.filter((e) => e.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields).toMatchObject({
      owner: "acme",
      repo: "app",
      code: "not-fast-forward",
    });
  });

  test("token never logged", async () => {
    const logger = recordingLogger();
    const tracer = recordingTracer();
    const { ws } = setup(logger, tracer);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    must(await ws.openChange(change(), { from: "main" }));
    must(await ws.push(REPO, { branch: "livespec/add-login", auth: AUTH }));
    await ws.push(REPO, { branch: "main", auth: AUTH });
    expect(tracer.spans.map((s) => s.name)).toContain("repo.push");
    expect(JSON.stringify({ l: logger.entries, s: tracer.spans })).not.toContain("secret-token");
  });
});

describe("RepoWorkspace verify base", () => {
  const VERIFY = `${CLONE}/.worktrees/.verify-r1`;

  test("Base revision resolves to a sha", async () => {
    const { git, ws } = await opened();
    const sha = must(await ws.resolveCommit(REPO, "main"));
    expect(sha).not.toBe("");
    expect(sha).toBe(must(await git.resolveRef(CLONE, "main")));
  });

  test("Unknown revision", async () => {
    const { ws } = await opened();
    expect(code(await ws.resolveCommit(REPO, "nope"))).toBe("not-found");
  });

  test("Temporary worktree at the base", async () => {
    const { git, ws } = await opened();
    const wt = must(await ws.openChange(change(), { from: "main" }));
    await git.writeFile(wt.path, "a.ts", "a");
    must(await git.commitAll(wt.path, { message: "a" }));
    const before = must(await git.status(wt.path));
    const sha = must(await ws.resolveCommit(REPO, "livespec/add-login"));
    const info = must(await ws.openVerifyBase(REPO, { id: "r1", sha }));
    expect(info.path.endsWith("/.worktrees/.verify-r1")).toBe(true);
    expect(info.branch).toBe("livespec-verify/r1");
    const listed = must(await git.listWorktrees(CLONE));
    expect(
      listed.some((w) => w.path.endsWith(".verify-r1") && w.branch === "livespec-verify/r1"),
    ).toBe(true);
    expect(must(await git.resolveRef(VERIFY, "HEAD"))).toBe(sha);
    expect(must(await git.status(wt.path))).toEqual(before);
  });

  test("existing path or branch", async () => {
    const { ws } = await opened();
    const sha = must(await ws.resolveCommit(REPO, "main"));
    must(await ws.openVerifyBase(REPO, { id: "r1", sha }));
    expect(code(await ws.openVerifyBase(REPO, { id: "r1", sha }))).toBe("exists");
  });

  test("Removal is forced and repeatable", async () => {
    const { git, ws } = await opened();
    const sha = must(await ws.resolveCommit(REPO, "main"));
    const info = must(await ws.openVerifyBase(REPO, { id: "r1", sha }));
    await git.writeFile(info.path, "junk.txt", "x");
    must(await ws.removeVerifyBase(REPO, { id: "r1" }));
    must(await ws.removeVerifyBase(REPO, { id: "r1" }));
    expect(must(await git.listWorktrees(CLONE)).some((w) => w.path.endsWith(".verify-r1"))).toBe(
      false,
    );
    expect(code(await git.resolveRef(CLONE, "livespec-verify/r1"))).toBe("not-found");
  });

  test("Verify branches are never pushed", async () => {
    const { git, ws } = await opened();
    const sha = must(await ws.resolveCommit(REPO, "main"));
    must(await ws.openVerifyBase(REPO, { id: "r1", sha }));
    expect(code(await ws.push(REPO, { branch: "livespec-verify/r1", auth: AUTH }))).toBe(
      "push-refused",
    );
    must(await git.fetch(CLONE, AUTH));
    expect(code(await git.resolveRef(CLONE, "origin/livespec-verify/r1"))).toBe("not-found");
  });

  test("invalid verify id", async () => {
    const { ws } = await opened();
    const sha = must(await ws.resolveCommit(REPO, "main"));
    expect(code(await ws.openVerifyBase(REPO, { id: "../x", sha }))).toBe("invalid-name");
    expect(code(await ws.removeVerifyBase(REPO, { id: "../x" }))).toBe("invalid-name");
  });

  test("spans are recorded", async () => {
    const tracer = recordingTracer();
    const { ws } = setup(noopLogger, tracer);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    const sha = must(await ws.resolveCommit(REPO, "main"));
    must(await ws.openVerifyBase(REPO, { id: "r1", sha }));
    must(await ws.removeVerifyBase(REPO, { id: "r1" }));
    const names = tracer.spans.map((s) => s.name);
    for (const n of ["repo.resolve-commit", "repo.open-verify-base", "repo.remove-verify-base"])
      expect(names).toContain(n);
  });
});

const WT = `${CLONE}/.worktrees/add-login`;
const spec = (path: string, content = path) => ({ path, content });

async function withChange() {
  const s = await opened();
  must(await s.ws.openChange(change(), { from: "main" }));
  return s;
}

async function seed(git: InMemoryGit, files: Record<string, string>, message = "seed") {
  for (const [p, c] of Object.entries(files)) await git.writeFile(WT, p, c);
  must(await git.commitAll(WT, { message }));
}

const commit = (ws: RepoWorkspace, files: { path: string; content: string }[], dir = "specs") =>
  ws.commitDirectory(change(), { dir, files, message: "export specs" });

describe("commitDirectory", () => {
  test("Directory replaced and committed", async () => {
    const { git, ws } = await withChange();
    await seed(git, { "specs/old.md": "old", "specs/keep.md": "k" });
    const before = must(await git.status(WT)).head;
    const sha = must(await commit(ws, [spec("specs/keep.md", "new"), spec("specs/new.md")]));
    const status = must(await git.status(WT));
    expect(sha).toBe(status.head);
    const info = must(await git.readCommit(WT, status.head));
    expect(info.message).toBe("export specs");
    expect(info.parents).toEqual([before]);
    expect(must(await git.listFiles(WT, "specs/"))).toEqual(["specs/keep.md", "specs/new.md"]);
    expect(await git.readFile(WT, "specs/keep.md")).toBe("new");
    expect(await git.readFile(WT, "specs/old.md")).toBeNull();
    expect(status.clean).toBe(true);
  });

  test("Same files make no commit", async () => {
    const { git, ws } = await withChange();
    must(await commit(ws, [spec("specs/a.md")]));
    const head = must(await git.status(WT)).head;
    expect(must(await commit(ws, [spec("specs/a.md")]))).toBeNull();
    expect(must(await git.status(WT)).head).toBe(head);
  });

  test("CRLF content re-commits unchanged", async () => {
    const { ws } = await withChange();
    const files = [spec("specs/a.md", "a\r\nb")];
    expect(must(await commit(ws, files))).not.toBeNull();
    expect(must(await commit(ws, files))).toBeNull();
  });

  test("Uncommitted edits inside the directory are replaced", async () => {
    const { git, ws } = await withChange();
    await git.writeFile(WT, "specs/x.md", "x");
    expect(must(await commit(ws, []))).toBeNull();
    expect(await git.readFile(WT, "specs/x.md")).toBeNull();
    expect(must(await git.status(WT)).clean).toBe(true);
  });

  test("Dirty outside the directory is refused", async () => {
    const { git, ws } = await withChange();
    await seed(git, { "src/a.ts": "a", "specs/a.md": "a" });
    const head = must(await git.status(WT)).head;
    await git.writeFile(WT, "src/a.ts", "changed");
    expect(code(await commit(ws, [spec("specs/b.md")]))).toBe("dirty");
    expect(must(await git.status(WT)).head).toBe(head);
    expect(await git.readFile(WT, "specs/b.md")).toBeNull();
  });

  test("File outside the directory is refused", async () => {
    const { git, ws } = await withChange();
    const bad = [
      commit(ws, [spec("src/a.ts")]),
      commit(ws, [spec("specs//a.md")]),
      commit(ws, [spec("specs/a.md", "1"), spec("specs/a.md", "2")]),
      commit(ws, [], "../specs"),
    ];
    for (const r of await Promise.all(bad)) expect(code(r)).toBe("invalid-name");
    expect(must(await git.status(WT)).clean).toBe(true);
    expect(must(await git.listFiles(WT, "specs/"))).toEqual([]);
  });

  test("Unknown change", async () => {
    const { ws } = await opened();
    expect(
      code(await ws.commitDirectory(change("nope"), { dir: "specs", files: [], message: "m" })),
    ).toBe("not-found");
  });

  test("Invalid directory wins over unknown change", async () => {
    const { ws } = await opened();
    const r = await ws.commitDirectory(change("nope"), {
      dir: "../specs",
      files: [],
      message: "m",
    });
    expect(code(r)).toBe("invalid-name");
  });

  test("Untracked file outside the directory is dirty", async () => {
    const { git, ws } = await withChange();
    await git.writeFile(WT, "notes.txt", "n");
    expect(code(await commit(ws, [spec("specs/a.md")]))).toBe("dirty");
  });

  test("directory commit is serialised with unit merges", async () => {
    const base = new InMemoryGit();
    base.createRemote(URL_, { "README.md": "x" }, AUTH);
    let inFlight = 0;
    let peak = 0;
    const git = new Proxy(base, {
      get(target, prop) {
        const value: unknown = Reflect.get(target, prop, target);
        if (typeof value !== "function") return value;
        return async (...args: unknown[]) => {
          inFlight++;
          peak = Math.max(peak, inFlight);
          try {
            await new Promise((r) => setTimeout(r, 0));
            const result: unknown = await Reflect.apply(value, target, args);
            return result;
          } finally {
            inFlight--;
          }
        };
      },
    });
    const ws = new RepoWorkspace({ git, logger: noopLogger, tracer: noopTracer });
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    must(await ws.openChange(change(), { from: "main" }));
    const u = must(await ws.openUnit(unit()));
    await base.writeFile(u.path, "form.ts", "f");
    must(await base.commitAll(u.path, { message: "form" }));
    peak = 0;
    const [a, b] = await Promise.all([commit(ws, [spec("specs/a.md")]), ws.mergeUnit(unit())]);
    expect(code(a)).toBe("ok");
    expect(code(b)).toBe("ok");
    expect(peak).toBe(1);
  });
});

describe("RepoWorkspace clone events", () => {
  const EVENTS = { projectId: idOf("project", "project-1"), host: "github.com" };
  const types = (bus: InMemoryEventBus) => bus.published.map((e) => e.type);
  const payloads = (bus: InMemoryEventBus): Readonly<Record<string, unknown>>[] =>
    bus.published.map((e) => (isRecord(e.payload) ? e.payload : {}));

  type EventDep = "bus" | "clock" | "ids";

  /** `without` leaves the named event dependencies out of the workspace deps. */
  function evented(over: Partial<RepoWorkspaceDeps> = {}, without: readonly EventDep[] = []) {
    const git = new InMemoryGit();
    git.createRemote(URL_, { "README.md": "x" }, AUTH);
    const bus = new InMemoryEventBus();
    const entries: LogEntry[] = [];
    const timers: (() => void)[] = [];
    const ws = new RepoWorkspace({
      git,
      logger: recordingLogger(entries),
      tracer: noopTracer,
      ...(without.includes("bus") ? {} : { bus }),
      ...(without.includes("clock")
        ? {}
        : { clock: new ManualClock(new Date("2026-01-01T00:00:00Z")) }),
      ...(without.includes("ids") ? {} : { ids: new SequentialIdGenerator() }),
      schedule: (fn) => {
        timers.push(fn);
        return () => {};
      },
      ...over,
    });
    return { git, bus, ws, entries, timers };
  }

  test("success ends resolving 100 then succeeded, with caller's ids and repo payload", async () => {
    const { git, bus, ws } = evented();
    git.scriptCloneProgress(URL_, [10, 50, 100]);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
    const events = bus.published;
    const last = events.at(-1);
    expect(last?.type).toBe("project.clone-finished");
    expect(payloads(bus).at(-1)).toEqual({
      repo: { host: "github.com", owner: "acme", name: "app" },
      outcome: "succeeded",
    });
    expect(payloads(bus).at(-2)).toMatchObject({ phase: "resolving", percent: 100 });
    for (const e of events) {
      expect<unknown>("projectId" in e ? e.projectId : undefined).toBe("project-1");
      expect("repo" in e.payload ? e.payload.repo : undefined).toEqual({
        host: "github.com",
        owner: "acme",
        name: "app",
      });
    }
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  });

  test("progress inside the window is throttled by the injected timer", async () => {
    const { git, bus, ws, timers } = evented();
    git.scriptCloneProgress(
      URL_,
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
    const progress = payloads(bus).filter((p) => "percent" in p);
    expect(progress.length).toBeLessThan(5);
    expect(timers.length).toBeGreaterThan(0);
    expect(payloads(bus).at(-2)).toMatchObject({ phase: "resolving", percent: 100 });
  });

  test("wrong token fails the clone and the last event is failed", async () => {
    const { bus, ws } = evented();
    const r = await ws.openProject(REPO, {
      url: URL_,
      auth: { username: "u", token: "wrong" },
      events: EVENTS,
    });
    expect(code(r)).toBe("unauthorized");
    expect(types(bus).at(-1)).toBe("project.clone-finished");
    expect(payloads(bus).at(-1)?.outcome).toBe("failed");
  });

  test("reuse and refused url publish nothing", async () => {
    const { bus, ws } = evented();
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    expect(must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS })).reused).toBe(
      true,
    );
    const refused = await ws.openProject(
      { ...REPO, repo: "other" },
      { url: "https://user:token@h/acme/app", events: EVENTS },
    );
    expect(code(refused)).toBe("invalid-name");
    expect(bus.published).toEqual([]);
  });

  test("no events option or no bus publishes nothing and still clones", async () => {
    const a = evented();
    must(await a.ws.openProject(REPO, { url: URL_, auth: AUTH }));
    expect(a.bus.published).toEqual([]);
    const b = evented({}, ["bus"]);
    const clone = must(await b.ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
    expect(clone.reused).toBe(false);
    expect(b.bus.published).toEqual([]);
  });

  test("abort before the call: no clone, no directory, cancelled last", async () => {
    const { git, bus, ws } = evented();
    const r = await ws.openProject(REPO, {
      url: URL_,
      auth: AUTH,
      signal: AbortSignal.abort(),
      events: EVENTS,
    });
    expect(code(r)).toBe("failed");
    expect(!r.ok && r.error.details).toMatchObject({ cancelled: true });
    expect((await git.status(CLONE)).ok).toBe(false);
    expect(types(bus)).toEqual(["project.clone-finished"]);
    expect(payloads(bus).at(-1)?.outcome).toBe("cancelled");
  });

  test("abort while held: cancelled, no directory, retry works", async () => {
    const { git, bus, ws } = evented();
    const release = git.holdClone(URL_);
    const controller = new AbortController();
    const pending = ws.openProject(REPO, {
      url: URL_,
      auth: AUTH,
      signal: controller.signal,
      events: EVENTS,
    });
    await new Promise((r) => setTimeout(r, 0));
    controller.abort();
    release();
    const r = await pending;
    expect(code(r)).toBe("failed");
    expect(!r.ok && r.error.details).toMatchObject({ cancelled: true });
    expect((await git.status(CLONE)).ok).toBe(false);
    expect(types(bus).at(-1)).toBe("project.clone-finished");
    expect(payloads(bus).at(-1)?.outcome).toBe("cancelled");
    expect(must(await ws.openProject(REPO, { url: URL_, auth: AUTH })).reused).toBe(false);
  });

  test("cancel with only a signal works and publishes nothing", async () => {
    const { git, bus, ws } = evented();
    const release = git.holdClone(URL_);
    const controller = new AbortController();
    const pending = ws.openProject(REPO, { url: URL_, auth: AUTH, signal: controller.signal });
    await new Promise((r) => setTimeout(r, 0));
    controller.abort();
    release();
    const r = await pending;
    expect(!r.ok && r.error.details).toMatchObject({ cancelled: true });
    expect((await git.status(CLONE)).ok).toBe(false);
    expect(bus.published).toEqual([]);
  });

  test("late abort changes nothing", async () => {
    const { git, bus, ws } = evented();
    const controller = new AbortController();
    const clone = must(
      await ws.openProject(REPO, {
        url: URL_,
        auth: AUTH,
        signal: controller.signal,
        events: EVENTS,
      }),
    );
    const count = bus.published.length;
    controller.abort();
    await new Promise((r) => setTimeout(r, 0));
    expect(clone.reused).toBe(false);
    expect((await git.status(CLONE)).ok).toBe(true);
    expect(bus.published.length).toBe(count);
  });

  test("failing bus is logged at warn and the clone succeeds", async () => {
    const bus = new InMemoryEventBus();
    bus.publish = () => Promise.reject(new Error("bus down"));
    const { ws, entries } = evented({ bus });
    const clone = must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
    expect(clone.path).toBe(CLONE);
    const warns = entries.filter((e) => e.level === "warn" && e.msg === "event publish failed");
    expect(warns.length).toBeGreaterThan(0);
    expect(JSON.stringify(entries)).not.toContain(AUTH.token);
  });

  test("Failed progress event", async () => {
    const ids = new SequentialIdGenerator();
    const next = ids.next.bind(ids);
    let failures = 1;
    ids.next = (kind) => {
      if (failures-- > 0) throw new TypeError("no id");
      return next(kind);
    };
    const { git, bus, ws, entries } = evented({ ids });
    git.scriptCloneProgress(URL_, [10, 50, 100]);
    const clone = must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
    expect(clone).toMatchObject({ path: CLONE, reused: false });
    expect(entries.filter((e) => e.level === "warn")).toEqual([
      {
        level: "warn",
        msg: "clone progress event failed",
        fields: { projectId: "project-1", error: "TypeError" },
      },
    ]);
    expect(types(bus)).toEqual(["project.clone-progress", "project.clone-finished"]);
    expect(payloads(bus)[0]).toMatchObject({ phase: "resolving", percent: 100 });
    expect(payloads(bus)[1]).toMatchObject({ outcome: "succeeded" });
  });

  test("a throwing git clone closes the throttle and rethrows", async () => {
    const git = new InMemoryGit();
    git.createRemote(URL_, { "README.md": "x" }, AUTH);
    git.scriptCloneProgress(URL_, [10, 20, 30]);
    const armed = new Set<number>();
    let n = 0;
    const throwing = new Proxy(git, {
      get(target, prop) {
        if (prop !== "clone") {
          const value: unknown = Reflect.get(target, prop, target);
          if (typeof value !== "function") return value;
          return (...args: unknown[]): unknown => Reflect.apply(value, target, args);
        }
        return async (_url: string, _dir: string, _auth?: GitAuth, opts?: CloneOptions) => {
          opts?.onProgress?.({ phase: "receiving", percent: 1 });
          opts?.onProgress?.({ phase: "receiving", percent: 2 });
          throw new Error("boom");
        };
      },
    });
    const bus = new InMemoryEventBus();
    const ws = new RepoWorkspace({
      git: throwing,
      logger: noopLogger,
      tracer: noopTracer,
      bus,
      clock: new ManualClock(new Date("2026-01-01T00:00:00Z")),
      ids: new SequentialIdGenerator(),
      schedule: () => {
        const id = n++;
        armed.add(id);
        return () => void armed.delete(id);
      },
    });
    let thrown: unknown;
    try {
      await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS });
    } catch (error) {
      thrown = error;
    }
    expect(thrown instanceof Error && thrown.message).toBe("boom");
    expect(armed.size).toBe(0);
    await new Promise((r) => setTimeout(r, 0));
    expect(types(bus)).not.toContain("project.clone-finished");
  });

  test("abort while queued with no existing clone: cancelled finish, no clone call", async () => {
    const { git, bus, ws } = evented();
    const release = git.holdClone(URL_);
    const first = ws.openProject(REPO, { url: URL_, auth: { username: "u", token: "wrong" } });
    await new Promise((r) => setTimeout(r, 0));
    const calls: string[] = [];
    const original = git.clone.bind(git);
    git.clone = (...args) => {
      calls.push(args[0]);
      return original(...args);
    };
    const controller = new AbortController();
    const second = ws.openProject(REPO, {
      url: URL_,
      auth: AUTH,
      signal: controller.signal,
      events: EVENTS,
    });
    await new Promise((r) => setTimeout(r, 0));
    controller.abort();
    release();
    expect(code(await first)).toBe("unauthorized");
    const r = await second;
    expect(calls).toEqual([]);
    expect(code(r)).toBe("failed");
    expect(!r.ok && r.error.details).toMatchObject({ cancelled: true });
    expect(types(bus)).toEqual(["project.clone-finished"]);
    expect(payloads(bus).at(-1)?.outcome).toBe("cancelled");
  });

  test("aborted signal with an existing clone reuses it and publishes nothing", async () => {
    const { bus, ws } = evented();
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH }));
    const r = must(
      await ws.openProject(REPO, {
        url: URL_,
        auth: AUTH,
        signal: AbortSignal.abort(),
        events: EVENTS,
      }),
    );
    expect(r.reused).toBe(true);
    expect(bus.published).toEqual([]);
  });

  test("refusal wins over an aborted signal", async () => {
    const { bus, ws } = evented();
    const signal = AbortSignal.abort();
    expect(
      code(await ws.openProject({ ...REPO, owner: ".." }, { url: URL_, signal, events: EVENTS })),
    ).toBe("invalid-name");
    expect(
      code(
        await ws.openProject(REPO, {
          url: "https://user:token@h/acme/app",
          signal,
          events: EVENTS,
        }),
      ),
    ).toBe("invalid-name");
    expect(bus.published).toEqual([]);
  });

  test("partial deps publish nothing and still clone", async () => {
    const omissions: readonly (readonly EventDep[])[] = [
      ["bus", "ids"],
      ["bus", "clock"],
      ["clock", "ids"],
    ];
    for (const without of omissions) {
      const { bus, ws } = evented({}, without);
      const clone = must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
      expect(clone.reused).toBe(false);
      expect(bus.published).toEqual([]);
    }
  });

  test("events carry occurredAt from the injected clock", async () => {
    const at = new Date("2030-05-06T07:08:09Z");
    const { bus, ws } = evented({ clock: new ManualClock(at) });
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
    expect(bus.published.length).toBeGreaterThan(0);
    for (const e of bus.published) expect(e.occurredAt).toEqual(at);
  });

  test("exact throttle: first progress at once, the rest at window end", async () => {
    const { git, bus, ws, timers } = evented();
    git.scriptCloneProgress(URL_, [10, 20, 30, 40]);
    must(await ws.openProject(REPO, { url: URL_, auth: AUTH, events: EVENTS }));
    // 10 at once; 20, 30, 40 and resolving 100 collapse into the pending newest,
    // published by the flush before finish (the timer never fired).
    const progress = payloads(bus).filter((p) => "percent" in p);
    expect(progress.map((p) => [p.phase, p.percent])).toEqual([
      ["receiving", 10],
      ["resolving", 100],
    ]);
    expect(timers.length).toBe(1);
  });
});
