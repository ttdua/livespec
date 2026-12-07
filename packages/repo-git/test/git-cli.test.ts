import { afterAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { domainError, err, type GitErrorCode, type Result } from "@livespec/contracts";
import type { DomainError } from "@livespec/contracts";
import { GitCli } from "../src/index.ts";
import type { CommandRunner } from "../src/index.ts";
import { recordingCommandRunner } from "../src/testing.ts";
import { cliSubject, nonCommentLines } from "./support/subject.ts";
import { cleanupTemp, makeTemp } from "./support/temp.ts";

afterAll(cleanupTemp);

function must<T>(result: Result<T, DomainError<GitErrorCode>>): T {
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

  test("git older than 2.32 is refused", async () => {
    const seen = { env: [] };
    const git = new GitCli({ runner: spawnLike("git version 2.31.0\n", seen) });
    const result = await git.getConfig(makeTemp(), "a.b");
    expect(!result.ok && result.error).toEqual(
      domainError("failed", "git 2.32 or later is required"),
    );
  });

  test("the version is checked once", async () => {
    const seen = { env: [] };
    const runner = recordingCommandRunner(spawnLike("git version 2.40.0\n", seen));
    const git = new GitCli({ runner });
    await git.getConfig(makeTemp(), "a.b");
    await git.getConfig(makeTemp(), "a.b");
    expect(runner.calls.filter((c) => c.args[0] === "--version")).toHaveLength(1);
  });

  test("prompts are disabled in every command environment", async () => {
    const seen: { env: Readonly<Record<string, string>>[] } = { env: [] };
    const git = new GitCli({ runner: spawnLike("git version 2.40.0\n", seen) });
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
    const result = await new GitCli({ runner }).getConfig(makeTemp(), "a.b");
    expect(result).toEqual(err(domainError("failed", "git is not available: spawn exploded")));
  });
});
