import { afterAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { domainError, err, type GitErrorCode, type Result } from "@livespec/contracts";
import type { DomainError } from "@livespec/contracts";
import { noopLogger, noopTracer } from "@livespec/contracts/fakes";
import { GitCli, RepoWorkspace, type RepoWorkspaceErrorCode } from "../src/index.ts";
import { bunCommandRunner, type CommandRunner } from "../src/git-cli/runner.ts";
import { recordingCommandRunner } from "./testing.ts";
import { cliSubject, nonCommentLines } from "./support/subject.ts";
import { cleanupTemp, makeTemp } from "./support/temp.ts";

afterAll(cleanupTemp);

function must<T>(result: Result<T, DomainError<GitErrorCode | RepoWorkspaceErrorCode>>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.value;
}

describe("GitCli", () => {
  test("token is not in the process arguments", async () => {
    const runner = recordingCommandRunner();
    const s = cliSubject({ runner });
    must(
      await s.git.clone(s.remoteUrl, join(s.workDir, "c"), {
        username: "u",
        token: "secret-token",
      }),
    );
    expect(runner.calls.length).toBeGreaterThan(0);
    expect(runner.calls.flatMap((c) => c.args).join(" ")).not.toContain("secret-token");
  });

  test("merge after a conflict still works", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const add = async (name: string, branch: string) => {
      const path = join(s.workDir, `wt-${name}`);
      must(await s.git.addWorktree(clone, { path, branch, from: "main" }));
      return path;
    };
    const a = await add("a", "a");
    const b = await add("b", "b");
    const c = await add("c", "c");
    await s.writeFile(a, "same.txt", "from a");
    must(await s.git.commitAll(a, { message: "a" }));
    await s.writeFile(b, "same.txt", "from b");
    must(await s.git.commitAll(b, { message: "b" }));
    await s.writeFile(c, "c.txt", "c");
    must(await s.git.commitAll(c, { message: "c" }));
    const conflict = await s.git.merge(b, "a", { message: "merge a" });
    expect(!conflict.ok && conflict.error.code).toBe("conflict");
    must(await s.git.merge(b, "c", { message: "merge c" }));
    expect(await s.readFile(b, "c.txt")).toBe("c");
  });

  test("a submodule mark that cannot be determined fails the status", async () => {
    const runner: CommandRunner = async (args, opts) =>
      args[0] === "ls-files"
        ? { code: 128, stdout: "", stderr: "fatal: unreadable index", timedOut: false }
        : bunCommandRunner(args, opts);
    const s = cliSubject({ runner });
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const status = await s.git.status(clone);
    expect(!status.ok && status.error.code).toBe("failed");
  });

  test("merge and fast-forward refuse a dirty worktree", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    await s.writeFile(clone, "x.txt", "x");
    const merged = await s.git.merge(clone, "origin/main", { message: "m" });
    expect(!merged.ok && merged.error.code).toBe("dirty");
    const forwarded = await s.git.fastForward(clone, "origin/main");
    expect(!forwarded.ok && forwarded.error.code).toBe("dirty");
  });

  test("commits with no common ancestor have no merge base", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    await Bun.$`git -C ${clone} checkout --quiet --orphan lone`.quiet();
    must(await s.git.commitAll(clone, { message: "lone" }));
    const result = await s.git.mergeBase(clone, "main", "lone");
    expect(!result.ok && result.error.code).toBe("not-found");
  });

  test("failed clone leaves no directory", async () => {
    const s = cliSubject();
    const dir = join(s.workDir, "gone");
    const result = await s.git.clone(`file://${s.workDir}/missing.git`, dir);
    expect(result.ok).toBe(false);
    expect(existsSync(dir)).toBe(false);
  });

  test("a failed clone keeps a directory that already existed", async () => {
    const s = cliSubject();
    const dir = join(s.workDir, "kept");
    await Bun.write(join(dir, "mine.txt"), "mine");
    const result = await s.git.clone(`file://${s.workDir}/missing.git`, dir);
    expect(result.ok).toBe(false);
    expect(existsSync(join(dir, "mine.txt"))).toBe(true);
  });

  test("a folder nested in a repository is not a repository", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    await Bun.write(join(clone, "sub", "f.txt"), "f");
    const result = await s.git.status(join(clone, "sub"));
    expect(!result.ok && result.error.code).toBe("not-found");
  });

  test("a missing config key is null", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    expect(must(await s.git.getConfig(clone, "livespec.nothing"))).toBeNull();
  });

  test("the main worktree is not removed", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const result = await s.git.removeWorktree(clone, clone, { force: true });
    expect(!result.ok && result.error.code).toBe("failed");
  });

  test.each([
    ["without --force by default", undefined, []],
    ["without --force when force is false", { force: false }, []],
    ["with --force when forced", { force: true }, ["--force"]],
  ])("git removes a worktree %s", async (_name, opts, flags) => {
    const runner = recordingCommandRunner();
    const s = cliSubject({ runner });
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const path = join(s.workDir, "wt");
    must(await s.git.addWorktree(clone, { path, branch: "w", from: "main" }));
    must(await s.git.removeWorktree(clone, path, opts));
    const removals = runner.calls
      .map((c) => c.args)
      .filter((args) => args.includes("worktree") && args.includes("remove"));
    expect(removals).toEqual([["worktree", "remove", ...flags, path]]);
  });

  test("a worktree whose folder is gone is removed without force", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const path = join(s.workDir, "wt");
    must(await s.git.addWorktree(clone, { path, branch: "w", from: "main" }));
    await rm(path, { recursive: true });
    must(await s.git.removeWorktree(clone, path));
    expect(must(await s.git.listWorktrees(clone))).toHaveLength(1);
  });

  test("a worktree folder whose state cannot be read is dirty", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const path = join(s.workDir, "wt");
    must(await s.git.addWorktree(clone, { path, branch: "w", from: "main" }));
    await rm(join(path, ".git"));
    const refused = await s.git.removeWorktree(clone, path);
    expect(!refused.ok && refused.error.code).toBe("dirty");
    expect(await s.readFile(path, "README.md")).not.toBeNull();
  });

  test("a worktree folder with a damaged index is dirty and names the reason", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const path = join(s.workDir, "wt");
    must(await s.git.addWorktree(clone, { path, branch: "w", from: "main" }));
    await Bun.write(join(clone, ".git", "worktrees", "wt", "index"), "damaged");
    expect(await s.git.removeWorktree(clone, path)).toMatchObject({
      ok: false,
      error: {
        code: "dirty",
        message: expect.stringContaining("index"),
        details: { statusCode: "failed" },
      },
    });
    expect(await s.readFile(path, "README.md")).not.toBeNull();
  });

  test("a worktree path behind a symlink compares equal", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const link = join(makeTemp(), "link");
    await Bun.$`ln -s ${s.workDir} ${link}`.quiet();
    const viaLink = join(link, "wt");
    const info = must(await s.git.addWorktree(clone, { path: viaLink, branch: "w", from: "main" }));
    expect(info.path).toBe(join(s.workDir, "wt"));
    must(await s.git.removeWorktree(clone, viaLink));
  });
});

describe("readExcludes fixture", () => {
  test("drops the comment lines of a fresh clone", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    must(await s.git.addExcludes(clone, [".pi/skills/"]));
    expect(await s.readExcludes(clone)).toEqual([".pi/skills/"]);
  });

  test("nonCommentLines keeps patterns only", () => {
    expect(nonCommentLines("# c\n\na\n#b\nc\n")).toEqual(["a", "c"]);
  });
});

describe("environment and version", () => {
  const spawnLike =
    (version: string, seen: { env: Readonly<Record<string, string>>[] }): CommandRunner =>
    async (args, opts) => {
      seen.env.push(opts.env);
      if (args[0] === "--version") return { code: 0, stdout: version, stderr: "", timedOut: false };
      return { code: 0, stdout: "", stderr: "", timedOut: false };
    };

  test("git older than 2.38 is refused", async () => {
    const seen = { env: [] };
    const git = new GitCli({ logger: noopLogger, runner: spawnLike("git version 2.37.9\n", seen) });
    const result = await git.getConfig(makeTemp(), "a.b");
    expect(!result.ok && result.error).toEqual(
      domainError("failed", "git 2.38 or later is required"),
    );
  });

  test("the version is checked once", async () => {
    const seen = { env: [] };
    const runner = recordingCommandRunner(spawnLike("git version 2.40.0\n", seen));
    const git = new GitCli({ logger: noopLogger, runner });
    await git.getConfig(makeTemp(), "a.b");
    await git.getConfig(makeTemp(), "a.b");
    expect(runner.calls.filter((c) => c.args[0] === "--version")).toHaveLength(1);
  });

  test("prompts are disabled in every command environment", async () => {
    const seen: { env: Readonly<Record<string, string>>[] } = { env: [] };
    const git = new GitCli({ logger: noopLogger, runner: spawnLike("git version 2.40.0\n", seen) });
    await git.getConfig(makeTemp(), "a.b");
    expect(seen.env.length).toBeGreaterThan(0);
    for (const env of seen.env) {
      expect(env).toMatchObject({ GIT_ASKPASS: "", SSH_ASKPASS: "", GIT_TERMINAL_PROMPT: "0" });
    }
  });

  test("a runner that throws becomes a failed result", async () => {
    const runner: CommandRunner = async () => {
      throw new Error("spawn exploded");
    };
    const result = await new GitCli({ logger: noopLogger, runner }).getConfig(makeTemp(), "a.b");
    expect(result).toEqual(err(domainError("failed", "git is not available: spawn exploded")));
  });
});

describe("hardening", () => {
  const stub =
    (
      reply: (args: readonly string[]) => {
        code: number | null;
        stdout?: string;
        stderr?: string;
        timedOut?: boolean;
      },
    ): CommandRunner =>
    async (args) => {
      const r = reply(args);
      return {
        code: r.code,
        stdout: r.stdout ?? "",
        stderr: r.stderr ?? "",
        timedOut: r.timedOut ?? false,
      };
    };

  test("values that look like options are refused before git runs", async () => {
    const runner = recordingCommandRunner(
      stub(() => ({ code: 0, stdout: "git version 2.40.0\n" })),
    );
    const git = new GitCli({ logger: noopLogger, runner });
    const dir = makeTemp();
    const bad = "--upload-pack=x";
    const results = await Promise.all([
      git.clone(bad, join(dir, "c")),
      git.resolveRef(dir, bad),
      git.isAncestor(dir, bad, "main"),
      git.isAncestor(dir, "main", bad),
      git.containsWork(dir, bad, "main"),
      git.containsWork(dir, "main", bad),
      git.mergeBase(dir, bad, "main"),
      git.mergeBase(dir, "main", bad),
      git.diffStat(dir, bad, "main"),
      git.diffStat(dir, "main", bad),
      git.merge(dir, bad, { message: "m" }),
      git.fastForward(dir, bad),
      git.readCommit(dir, bad),
      git.addWorktree(dir, { path: join(dir, "w"), branch: bad, from: "main" }),
      git.addWorktree(dir, { path: join(dir, "w"), branch: "b", from: bad }),
      git.deleteBranch(dir, bad),
      git.push(dir, { url: bad, branch: "b" }),
      git.push(dir, { url: "file:///x", branch: bad }),
      git.getConfig(dir, bad),
      git.setConfig(dir, bad, "v"),
    ]);
    for (const r of results) expect(!r.ok && r.error.code).toBe("failed");
    expect(runner.calls).toHaveLength(0);
  });

  test("a top level that cannot be resolved is not-found, not a throw", async () => {
    const dir = makeTemp();
    const runner = stub((args) =>
      args[0] === "--version"
        ? { code: 0, stdout: "git version 2.40.0\n" }
        : { code: 0, stdout: "/definitely/missing/top\n" },
    );
    const result = await new GitCli({ logger: noopLogger, runner }).status(dir);
    expect(!result.ok && result.error.code).toBe("not-found");
  });

  test("a timed-out version check reports the cause and is retried", async () => {
    let calls = 0;
    const runner = stub((args) => {
      if (args[0] !== "--version") return { code: 1 };
      calls++;
      return calls === 1
        ? { code: null, timedOut: true }
        : { code: 0, stdout: "git version 2.40.0\n" };
    });
    const git = new GitCli({ logger: noopLogger, runner });
    const first = await git.getConfig(makeTemp(), "a.b");
    expect(!first.ok && first.error.message).toContain("timed out");
    expect(!first.ok && first.error.message).not.toContain("or later is required");
    await git.getConfig(makeTemp(), "a.b");
    expect(calls).toBe(2);
  });

  test("a failing version check reports its stderr", async () => {
    const runner = stub(() => ({ code: 127, stderr: "git: command not found" }));
    const result = await new GitCli({ logger: noopLogger, runner }).getConfig(makeTemp(), "a.b");
    expect(!result.ok && result.error.message).toContain("command not found");
  });

  test("a too-old version stays cached", async () => {
    let calls = 0;
    const runner = stub(() => {
      calls++;
      return { code: 0, stdout: "git version 2.37.9\n" };
    });
    const git = new GitCli({ logger: noopLogger, runner });
    await git.getConfig(makeTemp(), "a.b");
    await git.getConfig(makeTemp(), "a.b");
    expect(calls).toBe(1);
  });
});

describe("GitCli credentialed commands", () => {
  test("planted hooks and fsmonitor do not run with a token", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const hooks = join(s.workDir, "hooks");
    const marker = join(s.workDir, "marker");
    const monitor = join(s.workDir, "monitor.sh");
    await Bun.write(join(hooks, "pre-push"), `#!/bin/sh\nenv > "${marker}"\n`);
    await Bun.write(monitor, `#!/bin/sh\nenv > "${marker}"\n`);
    Bun.spawnSync(["chmod", "+x", join(hooks, "pre-push"), monitor]);
    must(await s.git.setConfig(clone, "core.hooksPath", hooks));
    must(await s.git.setConfig(clone, "core.fsmonitor", monitor));
    must(await s.git.setConfig(clone, "user.name", "t"));
    await s.writeFile(clone, "x.txt", "x");
    must(await s.git.commitAll(clone, { message: "x" }));
    must(await s.git.setConfig(clone, "core.fsmonitor", monitor));
    unlinkMarker(marker);
    must(
      await s.git.push(clone, {
        url: s.remoteUrl,
        branch: "main",
        auth: { username: "u", token: "tok-123" },
      }),
    );
    expect(existsSync(marker)).toBe(false);
  });

  test("a failed merge leaves no MERGE_HEAD and needs no identity", async () => {
    const bare = cliSubject();
    const clone = join(bare.workDir, "clone");
    must(await bare.git.clone(bare.remoteUrl, clone));
    const mk = async (name: string, content: string) => {
      const path = join(bare.workDir, `wt-${name}`);
      must(await bare.git.addWorktree(clone, { path, branch: name, from: "main" }));
      await bare.writeFile(path, `${name}.txt`, content);
      must(await bare.git.commitAll(path, { message: name }));
      return path;
    };
    const a = await mk("a", "a");
    await mk("b", "b");
    const noIdentity = new GitCli({
      logger: noopLogger,
      env: {
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: join(bare.workDir, "h"),
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "user.useConfigOnly",
        GIT_CONFIG_VALUE_0: "true",
      },
    });
    const failed = await noIdentity.merge(a, "b", { message: "m" });
    expect(failed.ok).toBe(false);
    const probe = Bun.spawnSync(["git", "rev-parse", "-q", "--verify", "MERGE_HEAD"], { cwd: a });
    expect(probe.exitCode).not.toBe(0);
    const status = await noIdentity.status(a);
    expect(status.ok && status.value.clean).toBe(true);
    const withId = new GitCli({
      logger: noopLogger,
      env: {
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: join(bare.workDir, "h"),
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "user.useConfigOnly",
        GIT_CONFIG_VALUE_0: "true",
        GIT_AUTHOR_NAME: "livespec",
        GIT_AUTHOR_EMAIL: "livespec@localhost",
        GIT_COMMITTER_NAME: "livespec",
        GIT_COMMITTER_EMAIL: "livespec@localhost",
      },
    });
    must(await withId.merge(a, "b", { message: "m" }));
  });
});

function unlinkMarker(path: string): void {
  rmSync(path, { force: true });
}

describe("verify worktree", () => {
  test("verify worktree on a real clone", async () => {
    const s = cliSubject();
    const ws = new RepoWorkspace({
      git: s.git,
      logger: noopLogger,
      tracer: noopTracer,
      schemes: ["file:"],
    });
    const ref = { root: join(s.workDir, "projects"), owner: "acme", repo: "app" };
    const project = must(await ws.openProject(ref, { url: s.remoteUrl }));
    const clone = project.path;
    const changeRef = { ...ref, change: "add-login" };
    const change = must(await ws.openChange(changeRef, { from: "main" }));
    await s.writeFile(change.path, "wip.txt", "uncommitted");
    const before = must(await s.git.status(change.path));

    const sha = must(await ws.resolveCommit(ref, "main"));
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    const verify = must(await ws.openVerifyBase(ref, { id: "r1", sha }));
    expect(must(await s.git.resolveRef(verify.path, "HEAD"))).toBe(sha);
    await s.writeFile(verify.path, "junk.txt", "dirty");
    must(await ws.removeVerifyBase(ref, { id: "r1" }));
    must(await ws.removeVerifyBase(ref, { id: "r1" }));

    expect(must(await s.git.status(change.path))).toEqual(before);
    expect(must(await s.git.listWorktrees(clone)).some((w) => w.path.endsWith(".verify-r1"))).toBe(
      false,
    );
    expect(await Bun.$`git -C ${clone} branch --list 'livespec-verify/*'`.text()).toBe("");
  });
});

describe("GitCli working files", () => {
  test("symlinked directory is not written through", async () => {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const wt = join(s.workDir, "wt-link");
    must(await s.git.addWorktree(clone, { path: wt, branch: "link", from: "main" }));
    mkdirSync(join(wt, "specs"));
    symlinkSync("..", join(wt, "specs", "link"));
    await s.writeFile(wt, "specs/a.md", "a");
    must(await s.git.commitAll(wt, { message: "link" }));

    const written = await s.git.writeFiles(wt, [{ path: "specs/link/x.md", content: "x" }]);
    expect(!written.ok && written.error.code).toBe("failed");
    expect(existsSync(join(wt, "x.md"))).toBe(false);

    expect(must(await s.git.listFiles(wt, "specs/"))).toContain("specs/link");
    must(await s.git.removeFiles(wt, ["specs/link"]));
    expect(existsSync(join(wt, "specs", "link"))).toBe(false);
    expect(existsSync(join(wt, "README.md"))).toBe(true);
  });
});

describe("GitCli working files with a filesystem fault", () => {
  // `specs/loop` links to itself, so any lstat through `specs/loop/sub` fails with ELOOP.
  async function looped() {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    await s.writeFile(clone, "specs/loop/sub/x.md", "x");
    must(await s.git.commitAll(clone, { message: "loop" }));
    rmSync(join(clone, "specs", "loop"), { recursive: true, force: true });
    symlinkSync("loop", join(clone, "specs", "loop"));
    return { s, clone };
  }

  test("listFiles reports failed instead of throwing", async () => {
    const { s, clone } = await looped();
    const listed = await s.git.listFiles(clone, "specs/");
    expect(!listed.ok && listed.error.code).toBe("failed");
  });

  test("writeFiles reports failed instead of throwing", async () => {
    const { s, clone } = await looped();
    const written = await s.git.writeFiles(clone, [{ path: "specs/loop/sub/y.md", content: "y" }]);
    expect(!written.ok && written.error.code).toBe("failed");
  });

  test("removeFiles reports failed instead of throwing", async () => {
    const { s, clone } = await looped();
    const removed = await s.git.removeFiles(clone, ["specs/loop/sub/x.md"]);
    expect(!removed.ok && removed.error.code).toBe("failed");
  });
});

describe("GitCli working files outside the worktree", () => {
  async function linked(target: string, link: string) {
    const s = cliSubject();
    const clone = join(s.workDir, "clone");
    must(await s.git.clone(s.remoteUrl, clone));
    const wt = join(s.workDir, "wt-out");
    must(await s.git.addWorktree(clone, { path: wt, branch: "out", from: "main" }));
    const outside = join(s.workDir, "outside");
    mkdirSync(outside);
    await Bun.write(join(outside, "x.md"), "keep");
    mkdirSync(join(wt, "specs"));
    symlinkSync(join(outside, target), join(wt, link));
    return { s, wt, outside };
  }

  test("removal through a symlinked directory leaves the target", async () => {
    const { s, wt, outside } = await linked("", "specs/out");
    const removed = await s.git.removeFiles(wt, ["specs/out/x.md"]);
    expect(!removed.ok && removed.error.code).toBe("failed");
    expect(await Bun.file(join(outside, "x.md")).text()).toBe("keep");
  });

  test("write to a symlinked file is refused", async () => {
    const { s, wt, outside } = await linked("x.md", "specs/a.md");
    const written = await s.git.writeFiles(wt, [
      { path: "specs/b.md", content: "b" },
      { path: "specs/a.md", content: "changed" },
    ]);
    expect(!written.ok && written.error.code).toBe("failed");
    expect(await Bun.file(join(outside, "x.md")).text()).toBe("keep");
    expect(existsSync(join(wt, "specs", "b.md"))).toBe(false);
  });

  test("a symlinked file is removed without its target", async () => {
    const { s, wt, outside } = await linked("x.md", "specs/a.md");
    must(await s.git.removeFiles(wt, ["specs/a.md"]));
    expect(existsSync(join(wt, "specs", "a.md"))).toBe(false);
    expect(await Bun.file(join(outside, "x.md")).text()).toBe("keep");
  });
});
