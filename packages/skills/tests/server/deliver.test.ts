import { afterEach, describe, expect, test } from "bun:test";
import { noopLogger } from "@livespec/contracts/fakes";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err, ok } from "@livespec/contracts";
import { bunCommandRunner, GitCli } from "@livespec/repo-git";
import { gitLinkExcludes } from "../../src/adapters/link-excludes.ts";
import type { LinkExcludes } from "../../src/ports.ts";
import { file } from "../testing/files.ts";
import { deliverFlag, deliverInline, deliverProjectDir } from "../../src/server/deliver.ts";
import { buildLibrary, request, sessionId, type BuiltLibrary } from "./test-support.ts";

const identity = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};
const git = new GitCli({ logger: noopLogger, env: identity });
const sh = async (cwd: string, ...args: string[]) => {
  const r = await bunCommandRunner(args, { cwd, env: identity, timeoutMs: 30_000 });
  if (r.code !== 0) throw new Error(r.stderr);
};

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function setup(overrides: Parameters<typeof buildLibrary>[0] = {}) {
  const built: BuiltLibrary = await buildLibrary(overrides);
  cleanups.push(() => built.dispose());
  const tmp = await mkdtemp(join(tmpdir(), "skills-del-"));
  cleanups.push(() => rm(tmp, { recursive: true, force: true }));
  const store = join(tmp, "store");
  await mkdir(store, { recursive: true });
  return { ...built, tmp, store };
}

/** A clone with a worktree, as the app creates for a session. */
async function gitWorktree(tmp: string): Promise<string> {
  const repo = join(tmp, "repo");
  const wt = join(tmp, "wt");
  await mkdir(repo);
  await sh(repo, "init", "-q", "-b", "main");
  await writeFile(join(repo, "f"), "1");
  await sh(repo, "add", ".");
  await sh(repo, "commit", "-q", "-m", "one");
  const r = await git.addWorktree(repo, { path: wt, branch: "work", from: "main" });
  if (!r.ok) throw new Error(r.error.message);
  return wt;
}

const target = (store: string, name: string) => join(store, name);

describe("deliverFlag", () => {
  test("returns the paths in order and delivers every skill", () => {
    const d = deliverFlag([
      { name: "a", path: "/x/a" },
      { name: "b", path: "/x/b" },
    ]);
    expect(d.skillPaths).toEqual(["/x/a", "/x/b"]);
    expect(d.results.map((r) => [r.name, r.path, r.outcome])).toEqual([
      ["a", "/x/a", "delivered"],
      ["b", "/x/b", "delivered"],
    ]);
    expect(d.links).toEqual([]);
    expect(d.inlineText).toBe("");
  });
});

describe("deliverInline", () => {
  test("Inline text in set order", async () => {
    const wt = await mkdtemp(join(tmpdir(), "skills-inl-"));
    cleanups.push(() => rm(wt, { recursive: true, force: true }));
    const d = deliverInline([
      { name: "a", files: [file("SKILL.md", "A text")] },
      { name: "b", files: [file("SKILL.md", "B text"), file("ref.md", "x")] },
    ]);
    expect(d.inlineText).toBe(
      '<skill name="a">\nA text\n</skill>\n\n<skill name="b">\nB text\n(1 supporting file(s) not included)\n</skill>',
    );
    expect(d.results.map((r) => [r.name, r.path, r.outcome])).toEqual([
      ["a", null, "delivered"],
      ["b", null, "delivered"],
    ]);
    expect(await readdir(wt)).toEqual([]);
  });
});

describe("deliverProjectDir", () => {
  test("Links stay out of git status", async () => {
    const s = await setup({ excludes: gitLinkExcludes(git) });
    const wt = await gitWorktree(s.tmp);
    const d = await deliverProjectDir(s.deps, wt, [{ name: "a", path: target(s.store, "a") }]);
    expect(d.ok && d.value.results[0]).toMatchObject({
      outcome: "delivered",
      path: target(s.store, "a"),
    });
    expect(await readlink(join(wt, ".agents/skills/a"))).toBe(target(s.store, "a"));
    expect(await readlink(join(wt, ".claude/skills/a"))).toBe(target(s.store, "a"));
    const status = await git.status(wt);
    expect(status.ok && status.value.clean).toBe(true);
    expect(d.ok && d.value.links.map((l) => l.excludePattern)).toEqual([
      "/.agents/skills/a",
      "/.claude/skills/a",
    ]);
  });

  test("User files are not touched", async () => {
    const added: string[][] = [];
    const excludes: LinkExcludes = {
      add: async (_dir, patterns) => {
        added.push([...patterns]);
        return ok(undefined);
      },
    };
    const s = await setup({ excludes });
    const wt = join(s.tmp, "wt");
    await mkdir(join(wt, ".claude/skills/a"), { recursive: true });
    await writeFile(join(wt, ".claude/skills/a/mine.md"), "mine");
    const d = await deliverProjectDir(s.deps, wt, [{ name: "a", path: target(s.store, "a") }]);
    expect(d.ok && d.value.results[0]?.outcome).toBe("delivered");
    expect(d.ok && d.value.warnings).toEqual([
      { code: "path-exists", skill: "a", path: ".claude/skills/a" },
    ]);
    expect(await readFile(join(wt, ".claude/skills/a/mine.md"), "utf8")).toBe("mine");
    expect(await readlink(join(wt, ".agents/skills/a"))).toBe(target(s.store, "a"));
    expect(added).toEqual([["/.agents/skills/a"]]);
  });

  test("Exclude failure writes no link", async () => {
    const excludes: LinkExcludes = { add: async () => err(domainError("failed", "no git")) };
    const s = await setup({ excludes });
    const wt = join(s.tmp, "wt");
    await mkdir(wt);
    const d = await deliverProjectDir(s.deps, wt, [{ name: "a", path: target(s.store, "a") }]);
    expect(!d.ok && d.error.code).toBe("exclude-failed");
    expect(await readdir(wt)).toEqual([]);
  });

  test("Symlinked parent is not followed", async () => {
    const added: string[][] = [];
    const excludes: LinkExcludes = {
      add: async (_dir, patterns) => {
        added.push([...patterns]);
        return ok(undefined);
      },
    };
    const s = await setup({ excludes });
    const wt = join(s.tmp, "wt");
    const outside = join(s.tmp, "outside");
    await mkdir(join(wt, ".agents"), { recursive: true });
    await mkdir(outside);
    await symlink(outside, join(wt, ".agents/skills"), "dir");
    const d = await deliverProjectDir(s.deps, wt, [{ name: "a", path: target(s.store, "a") }]);
    expect(await readdir(outside)).toEqual([]);
    expect(d.ok && d.value.warnings).toEqual([
      { code: "link-failed", skill: "a", path: ".agents/skills/a" },
    ]);
    expect(await readlink(join(wt, ".claude/skills/a"))).toBe(target(s.store, "a"));
    expect(added).toEqual([["/.claude/skills/a"]]);
  });

  test.skipIf(process.getuid?.() === 0)("Place that cannot be checked", async () => {
    const added: string[][] = [];
    const excludes: LinkExcludes = {
      add: async (_dir, patterns) => {
        added.push([...patterns]);
        return ok(undefined);
      },
    };
    const s = await setup({ excludes });
    const wt = join(s.tmp, "wt");
    const closed = join(wt, ".agents");
    await mkdir(closed, { recursive: true });
    await chmod(closed, 0o000);
    try {
      const d = await deliverProjectDir(s.deps, wt, [{ name: "a", path: target(s.store, "a") }]);
      expect(d.ok && d.value.warnings).toEqual([
        { code: "link-failed", skill: "a", path: ".agents/skills/a" },
      ]);
      expect(added).toEqual([["/.claude/skills/a"]]);
    } finally {
      await chmod(closed, 0o755);
    }
    expect(await readdir(closed)).toEqual([]);
  });

  test.skipIf(process.getuid?.() === 0)("Worktree that cannot be checked", async () => {
    const s = await setup();
    const closed = join(s.tmp, "closed");
    const wt = join(closed, "wt");
    await mkdir(wt, { recursive: true });
    await chmod(closed, 0o000);
    try {
      await expect(
        s.library.prepareSession(request({ delivery: "project-dir", worktreeDir: wt })),
      ).rejects.toMatchObject({ code: "EACCES" });
    } finally {
      await chmod(closed, 0o755);
    }
    expect(await readdir(wt)).toEqual([]);
    const stored = await s.library.deliveryFor(sessionId("s1"));
    expect(!stored.ok && stored.error.code).toBe("not-found");
  });

  test("a skill with neither link in place is not delivered with the first reason", async () => {
    const s = await setup();
    const wt = join(s.tmp, "wt");
    await mkdir(join(wt, ".agents/skills/a"), { recursive: true });
    await mkdir(join(wt, ".claude/skills/a"), { recursive: true });
    const d = await deliverProjectDir(s.deps, wt, [{ name: "a", path: target(s.store, "a") }]);
    expect(d.ok && d.value.results[0]).toMatchObject({
      outcome: "not-delivered",
      reason: "path-exists",
      path: null,
    });
    expect(d.ok && d.value.links).toEqual([]);
  });
});
