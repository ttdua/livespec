import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { systemCopyFiles } from "../src/checkout-copy/copy-files.ts";
import { discardPartial } from "../src/checkout-copy/discard-partial.ts";
import { dropSubmoduleGit } from "../src/checkout-copy/submodules.ts";
import {
  bunCommandRunner,
  createCheckoutCopier,
  type CommandRunner,
  type CopyFiles,
} from "../src/index.ts";
import {
  cleanupTemp,
  gitSync,
  isolatedGitEnv,
  makeTemp,
  seedBareRemote,
  withoutGitEnv,
} from "./support/temp.ts";

afterEach(cleanupTemp);

type Git = (cwd: string, ...args: string[]) => string;

function setUp() {
  const root = makeTemp();
  const env = isolatedGitEnv(root);
  const git: Git = (cwd, ...args) => gitSync(cwd, env, ...args);
  const remote = seedBareRemote(root, env);
  const clone = join(root, "clone");
  git(root, "clone", "-q", remote, clone);
  git(clone, "config", "remote.origin.pushurl", "disabled://agents-cannot-push");
  writeFileSync(join(clone, ".git/info/exclude"), "/.worktrees/\n*.log\n");
  const worktree = join(clone, ".worktrees/add-login");
  git(clone, "worktree", "add", "-q", "--no-track", "-b", "change/add-login", worktree, "main");
  return { root, env, git, remote, clone, worktree, to: join(root, "scratch", "work") };
}

type Setup = ReturnType<typeof setUp>;

function commitFile(s: Setup, dir: string, name: string): void {
  writeFileSync(join(dir, name), `${name}\n`);
  s.git(dir, "add", "--", name);
  s.git(dir, "commit", "-q", "-m", name);
}

/** One commit, one staged, one unstaged, one untracked and one ignored file. */
function makeChanges(s: Setup, dir: string): void {
  commitFile(s, dir, "committed.txt");
  writeFileSync(join(dir, "staged.txt"), "staged\n");
  s.git(dir, "add", "staged.txt");
  writeFileSync(join(dir, "README.md"), "# changed\n");
  writeFileSync(join(dir, "untracked.txt"), "untracked\n");
  writeFileSync(join(dir, "build.log"), "ignored\n");
}

async function copy(s: Setup, from: string): Promise<void> {
  const result = await createCheckoutCopier({ exec: { env: s.env } }).copy(from, s.to);
  expect(result).toEqual({ ok: true, value: undefined });
  expect(existsSync(`${s.to}.partial`)).toBe(false);
}

const status = (s: Setup, dir: string) => s.git(dir, "status", "--porcelain=v1", "--branch");
const refs = (s: Setup, dir: string) => s.git(dir, "for-each-ref");
const head = (s: Setup, dir: string) => s.git(dir, "rev-parse", "HEAD");

/** Runs git where a failure is expected. */
function tryGit(s: Setup, cwd: string, ...args: string[]) {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { ...withoutGitEnv(process.env), ...s.env },
  });
  return { code: proc.exitCode, stderr: proc.stderr.toString() };
}

describe("Working copy", () => {
  test("Copy shows the same state", async () => {
    const s = setUp();
    makeChanges(s, s.worktree);
    await copy(s, s.worktree);

    expect(status(s, s.to)).toBe(status(s, s.worktree));
    expect(status(s, s.to)).toContain("A  staged.txt");
    expect(s.git(s.to, "log", "--format=%H")).toBe(s.git(s.worktree, "log", "--format=%H"));
    expect(s.git(s.to, "diff", "--cached")).toBe(s.git(s.worktree, "diff", "--cached"));
    expect(refs(s, s.to)).toBe(refs(s, s.worktree));
    expect(readFileSync(join(s.to, "build.log"), "utf8")).toBe("ignored\n");
    expect(readFileSync(join(s.to, ".git/info/exclude"), "utf8")).toBe(
      readFileSync(join(s.clone, ".git/info/exclude"), "utf8"),
    );
  });

  test("a source without an exclude file gives a copy with an info folder", async () => {
    const s = setUp();
    rmSync(join(s.clone, ".git/info"), { recursive: true });
    await copy(s, s.worktree);
    expect(readdirSync(join(s.to, ".git/info"))).not.toContain("exclude");
  });

  test("Copy shows the same state on a main clone that tracks its upstream", async () => {
    const s = setUp();
    makeChanges(s, s.clone);
    await copy(s, s.clone);

    expect(status(s, s.to)).toBe(status(s, s.clone));
    expect(status(s, s.to)).toContain("## main...origin/main [ahead 1]");
    expect(s.git(s.to, "config", "remote.origin.url").trim()).toBe(s.remote);
  });

  test("the default branch of the origin stays a symbolic ref", async () => {
    const s = setUp();
    await copy(s, s.worktree);
    const originHead = ["symbolic-ref", "refs/remotes/origin/HEAD"] as const;
    expect(s.git(s.to, ...originHead)).toBe(s.git(s.clone, ...originHead));
  });

  test("a user config that renames the clone's remote does not change the copy", async () => {
    const s = setUp();
    const config = join(s.root, "gitconfig");
    writeFileSync(config, "[clone]\n\tdefaultRemoteName = upstream\n");
    const env = { ...s.env, GIT_CONFIG_GLOBAL: config };
    const result = await createCheckoutCopier({ exec: { env } }).copy(s.worktree, s.to);
    expect(result).toEqual({ ok: true, value: undefined });
    expect(s.git(s.to, "remote")).toBe("origin\n");
    expect(s.git(s.to, "config", "remote.origin.url").trim()).toBe(s.remote);
  });

  test("Push from the copy", async () => {
    const s = setUp();
    commitFile(s, s.worktree, "a.txt");
    await copy(s, s.worktree);
    const before = refs(s, s.remote);

    const push = tryGit(s, s.to, "push", "origin", "HEAD");

    expect(push.code).not.toBe(0);
    expect(push.stderr).toContain("disabled");
    expect(refs(s, s.remote)).toBe(before);
  });

  test("Main clone with worktrees", async () => {
    const s = setUp();
    await copy(s, s.clone);
    expect(readdirSync(s.to).toSorted()).toEqual([".git", "README.md"]);
  });

  test("Detached checkout", async () => {
    const s = setUp();
    s.git(s.worktree, "checkout", "-q", "--detach");
    commitFile(s, s.worktree, "detached.txt");
    await copy(s, s.worktree);

    expect(tryGit(s, s.to, "symbolic-ref", "-q", "HEAD").code).toBe(1);
    expect(head(s, s.to)).toBe(head(s, s.worktree));
    expect(status(s, s.to)).toBe(status(s, s.worktree));
  });

  test("a checkout without an origin does not name the clone as its origin", async () => {
    const s = setUp();
    s.git(s.clone, "remote", "remove", "origin");
    await copy(s, s.worktree);
    expect(tryGit(s, s.to, "config", "remote.origin.url").code).toBe(1);
  });

  test("a branch without commits is copied", async () => {
    const s = setUp();
    const empty = join(s.root, "empty");
    s.git(s.root, "init", "-q", "--initial-branch=trunk", empty);
    writeFileSync(join(empty, "staged.txt"), "staged\n");
    s.git(empty, "add", "staged.txt");
    await copy(s, empty);
    expect(status(s, s.to)).toBe(status(s, empty));
  });
});

describe("Working copy is separate from the clone", () => {
  test("Copy is writable and separate", async () => {
    const s = setUp();
    makeChanges(s, s.worktree);
    const before = { refs: refs(s, s.clone), status: status(s, s.worktree) };
    await copy(s, s.worktree);

    const objects = join(s.to, ".git/objects");
    const files = readdirSync(objects, { recursive: true, encoding: "utf8" })
      .map((name) => lstatSync(join(objects, name)))
      .filter((stat) => stat.isFile());
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((stat) => stat.nlink !== 1)).toEqual([]);

    commitFile(s, s.to, "from-copy.txt");
    s.git(s.to, "checkout", "-q", "-b", "x");
    expect({ refs: refs(s, s.clone), status: status(s, s.worktree) }).toEqual(before);
    expect(existsSync(join(s.worktree, "from-copy.txt"))).toBe(false);
  });

  test("Later commits do not reach the copy", async () => {
    const s = setUp();
    await copy(s, s.worktree);
    const before = { head: head(s, s.to), status: status(s, s.to) };
    commitFile(s, s.worktree, "later.txt");
    expect({ head: head(s, s.to), status: status(s, s.to) }).toEqual(before);
  });

  test("Change removed during a review", async () => {
    const s = setUp();
    commitFile(s, s.worktree, "reviewed.txt");
    const commit = head(s, s.worktree).trim();
    await copy(s, s.worktree);

    s.git(s.clone, "worktree", "remove", "--force", s.worktree);
    s.git(s.clone, "branch", "-D", "change/add-login");
    s.git(s.clone, "reflog", "expire", "--expire=now", "--expire-unreachable=now", "--all");
    s.git(s.clone, "prune", "--expire=now");

    expect(tryGit(s, s.clone, "cat-file", "-e", commit).code).not.toBe(0);
    expect(s.git(s.to, "log", "--format=%H")).toContain(commit);
    expect(s.git(s.to, "diff", "main...HEAD")).toContain("+reviewed.txt");
  });
});

test("a file staged while the git data is copied leaves no missing object", async () => {
  const s = setUp();
  const stagesAfterClone: CommandRunner = async (args, opts) => {
    const result = await bunCommandRunner(args, opts);
    if (args.includes("clone")) {
      writeFileSync(join(s.worktree, "late.txt"), "late\n");
      s.git(s.worktree, "add", "late.txt");
    }
    return result;
  };
  const copier = createCheckoutCopier({ exec: { env: s.env, runner: stagesAfterClone } });
  expect((await copier.copy(s.worktree, s.to)).ok).toBe(true);
  // Writes a tree from the index, which fails when a staged object is missing.
  expect(s.git(s.to, "write-tree")).toBe(s.git(s.to, "rev-parse", "HEAD^{tree}"));
});

describe("file names and kinds", () => {
  test("names that start with a dash, broken links and spaces are copied", async () => {
    const s = setUp();
    writeFileSync(join(s.worktree, "-x"), "dash\n");
    symlinkSync("nowhere", join(s.worktree, "broken"));
    symlinkSync("README.md", join(s.worktree, "link"));
    mkdirSync(join(s.worktree, "two words"));
    writeFileSync(join(s.worktree, "two words", "é.txt"), "deep\n");
    await copy(s, s.worktree);

    expect(readFileSync(join(s.to, "-x"), "utf8")).toBe("dash\n");
    expect(readlinkSync(join(s.to, "broken"))).toBe("nowhere");
    expect(readlinkSync(join(s.to, "link"))).toBe("README.md");
    expect(readFileSync(join(s.to, "two words", "é.txt"), "utf8")).toBe("deep\n");
  });

  test("a UNIX socket in the checkout does not fail the copy", async () => {
    const s = setUp();
    // In the main clone: its path stays below the OS limit for socket paths.
    using server = Bun.listen({ unix: join(s.clone, "s"), socket: { data: () => undefined } });
    expect(server.unix).toBe(join(s.clone, "s"));
    await copy(s, s.clone);
    expect(existsSync(join(s.to, "README.md"))).toBe(true);
  });

  test("a checkout that holds only .git is copied", async () => {
    const s = setUp();
    s.git(s.worktree, "rm", "-q", "README.md");
    expect(readdirSync(s.worktree)).toEqual([".git"]);
    await copy(s, s.worktree);
    expect(status(s, s.to)).toBe(status(s, s.worktree));
  });
});

const SUBMODULE = "libs/two words é";

/** Commits an initialised submodule at `SUBMODULE` in `dir`. */
function addSubmodule(s: Setup, dir: string): void {
  const env = { ...s.env, GIT_ALLOW_PROTOCOL: "file" };
  gitSync(dir, env, "submodule", "--quiet", "add", s.remote, SUBMODULE);
  s.git(dir, "commit", "-q", "-m", "add submodule");
}

function expectWorkingGitWithoutSubmoduleGit(s: Setup, from: string): void {
  expect(existsSync(join(from, SUBMODULE, ".git"))).toBe(true);
  expect(tryGit(s, s.to, "status")).toEqual({ code: 0, stderr: "" });
  expect(tryGit(s, s.to, "diff")).toEqual({ code: 0, stderr: "" });
  expect(status(s, s.to)).toBe(status(s, from));
  expect(readdirSync(join(s.to, SUBMODULE))).toEqual(["README.md"]);
}

describe("submodules", () => {
  test.each(["clone", "worktree"] as const)(
    "git works in the copy of a %s with an initialised submodule",
    async (kind) => {
      const s = setUp();
      addSubmodule(s, s[kind]);
      await copy(s, s[kind]);
      expectWorkingGitWithoutSubmoduleGit(s, s[kind]);
    },
  );

  test("a submodule that keeps its git data in its own folder loses it in the copy", async () => {
    const s = setUp();
    s.git(s.worktree, "clone", "-q", s.remote, SUBMODULE);
    s.git(s.worktree, "-c", "advice.addEmbeddedRepo=false", "add", SUBMODULE);
    await copy(s, s.worktree);
    expectWorkingGitWithoutSubmoduleGit(s, s.worktree);
  });

  test("a submodule that is not initialised is copied", async () => {
    const s = setUp();
    addSubmodule(s, s.worktree);
    s.git(s.worktree, "submodule", "--quiet", "deinit", "--force", SUBMODULE);
    await copy(s, s.worktree);
    expect(status(s, s.to)).toBe(status(s, s.worktree));
  });

  test("a submodule below a link to an outside folder leaves that folder alone", async () => {
    const s = setUp();
    addSubmodule(s, s.worktree);
    const outsideGit = join(s.root, "outside", "two words é", ".git");
    await Bun.write(outsideGit, "outside\n");
    rmSync(join(s.worktree, "libs"), { recursive: true });
    symlinkSync(join(s.root, "outside"), join(s.worktree, "libs"));
    await copy(s, s.worktree);

    expect(lstatSync(join(s.to, "libs")).isSymbolicLink()).toBe(true);
    expect(readFileSync(outsideGit, "utf8")).toBe("outside\n");
  });

  // Git lists such paths from a damaged index, and an agent can write the index of its checkout.
  test.each(["../outside", ".", "sub/../../outside"])(
    "the index path %s removes nothing",
    async (path) => {
      const root = makeTemp();
      const kept = [join(root, "outside/.git"), join(root, "copy/.git")];
      for (const file of kept) await Bun.write(file, "kept\n");
      mkdirSync(join(root, "copy/sub"));
      const entry = `160000 ${"0".repeat(40)} 0\t${path}\0`;
      await dropSubmoduleGit({ run: () => Promise.resolve(entry) }, join(root, "copy"));
      expect(kept.filter((file) => !existsSync(file))).toEqual([]);
    },
  );
});

/** Copies like production, then calls `after` with the number of the call. */
function copyingThen(after: (call: number) => void) {
  const state = { calls: 0 };
  const copyFiles: CopyFiles = async (from, to, names) => {
    const copied = await systemCopyFiles(from, to, names);
    state.calls += 1;
    after(state.calls);
    return copied;
  };
  return { state, copyFiles };
}

async function expectFailure(s: Setup, copyFiles: CopyFiles, code: string, step: string) {
  const result = await createCheckoutCopier({ exec: { env: s.env }, copyFiles }).copy(
    s.worktree,
    s.to,
  );
  if (result.ok) throw new Error("the copy succeeded");
  expect(result.error.code).toBe(code as typeof result.error.code);
  expect(result.error.message).toContain(step);
  expect(result.error.message).not.toContain("/");
  expect(existsSync(s.to)).toBe(false);
  expect(existsSync(`${s.to}.partial`)).toBe(false);
}

describe("Failed working copy", () => {
  test("Checkout moves during the copy", async () => {
    const s = setUp();
    const { state, copyFiles } = copyingThen((call) => {
      if (call === 1) commitFile(s, s.worktree, "late.txt");
    });
    const result = await createCheckoutCopier({ exec: { env: s.env }, copyFiles }).copy(
      s.worktree,
      s.to,
    );

    expect(result.ok).toBe(true);
    expect(state.calls).toBe(2);
    expect(head(s, s.to)).toBe(head(s, s.worktree));
    expect(readFileSync(join(s.to, "late.txt"), "utf8")).toBe("late.txt\n");
    expect(status(s, s.to)).toBe(status(s, s.worktree));
  });

  test("a branch switch at the same commit counts as a move", async () => {
    const s = setUp();
    const { state, copyFiles } = copyingThen((call) => {
      if (call === 1) s.git(s.worktree, "checkout", "-q", "-b", "other");
    });
    const result = await createCheckoutCopier({ exec: { env: s.env }, copyFiles }).copy(
      s.worktree,
      s.to,
    );

    expect(result.ok).toBe(true);
    expect(state.calls).toBe(2);
    expect(status(s, s.to)).toBe("## other\n");
  });

  test("Checkout never settles", async () => {
    const s = setUp();
    const { state, copyFiles } = copyingThen((call) =>
      commitFile(s, s.worktree, `late-${call}.txt`),
    );
    await expectFailure(s, copyFiles, "moved", "read head");
    expect(state.calls).toBe(3);
  });

  test("Copy error", async () => {
    const s = setUp();
    await expectFailure(s, () => Promise.resolve({ ok: false }), "failed", "copy files");
  });

  test.each([
    [{ ok: false, exitCode: 23 }, "copy files failed (exit code 23)"],
    [{ ok: false, exitCode: null, timedOut: true }, "copy files failed (timed out)"],
  ])("a failed copy command gives its cause: %p", async (outcome, message) => {
    const s = setUp();
    const copyFiles: CopyFiles = () => Promise.resolve(outcome);
    const result = await createCheckoutCopier({ exec: { env: s.env }, copyFiles }).copy(
      s.worktree,
      s.to,
    );
    expect(result).toMatchObject({ ok: false, error: { message } });
  });

  test("a thrown system error gives its code", async () => {
    const s = setUp();
    const copyFiles: CopyFiles = () =>
      Promise.reject(Object.assign(new Error("/secret"), { code: "ENOSPC" }));
    const result = await createCheckoutCopier({ exec: { env: s.env }, copyFiles }).copy(
      s.worktree,
      s.to,
    );
    expect(result).toMatchObject({ error: { message: "copy files failed (ENOSPC)" } });
  });

  test.skipIf(process.getuid?.() === 0)(
    "a partial copy that cannot be removed is reported as its own step",
    async () => {
      const s = setUp();
      const parent = dirname(s.to);
      const copyFiles: CopyFiles = async () => {
        chmodSync(parent, 0o555);
        return { ok: false, exitCode: 1 };
      };
      try {
        const result = await createCheckoutCopier({ exec: { env: s.env }, copyFiles }).copy(
          s.worktree,
          s.to,
        );
        expect(result).toMatchObject({
          error: {
            message: "copy files failed (exit code 1); remove partial copy failed (EACCES)",
          },
        });
      } finally {
        chmodSync(parent, 0o755);
      }
    },
  );

  test("a copy error caused by a move is tried again", async () => {
    const s = setUp();
    const state = { calls: 0 };
    const copyFiles: CopyFiles = async (from, to, names) => {
      state.calls += 1;
      if (state.calls > 1) return systemCopyFiles(from, to, names);
      commitFile(s, s.worktree, "late.txt");
      return { ok: false };
    };
    const result = await createCheckoutCopier({ exec: { env: s.env }, copyFiles }).copy(
      s.worktree,
      s.to,
    );
    expect(result.ok).toBe(true);
    expect(state.calls).toBe(2);
    expect(existsSync(join(s.to, "late.txt"))).toBe(true);
  });

  test("a partial copy with a read-only folder is removed", async () => {
    const s = setUp();
    const locked = join(s.worktree, "locked");
    mkdirSync(locked);
    writeFileSync(join(locked, "file"), "x");
    chmodSync(locked, 0o555);
    try {
      const copyThenFail: CopyFiles = async (from, to, names) => {
        await systemCopyFiles(from, to, names);
        return { ok: false };
      };
      await expectFailure(s, copyThenFail, "failed", "copy files");
    } finally {
      chmodSync(locked, 0o755);
    }
  });

  test("removing a partial copy leaves the targets of its links as they were", async () => {
    const root = makeTemp();
    const outside = join(root, "outside");
    await Bun.write(outside, "outside\n");
    chmodSync(outside, 0o444);
    const locked = join(root, "partial/locked");
    mkdirSync(locked, { recursive: true });
    symlinkSync(outside, join(locked, "link"));
    chmodSync(locked, 0o555);

    await discardPartial(join(root, "partial"));

    expect(existsSync(join(root, "partial"))).toBe(false);
    expect(statSync(outside).mode & 0o777).toBe(0o444);
  });

  test("an error of the git copy names its step", async () => {
    const s = setUp();
    // `git clone` refuses a target that is not empty.
    const blocksGitData: CopyFiles = async (_from, to) => {
      await Bun.write(join(to, ".git/blocker"), "x");
      return { ok: true };
    };
    await expectFailure(s, blocksGitData, "failed", "copy git data failed (exit code 128)");
  });

  test("a folder that is not a checkout fails while reading HEAD", async () => {
    const s = setUp();
    const result = await createCheckoutCopier({ exec: { env: s.env } }).copy(s.root, s.to);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "failed", message: "read head failed" },
    });
  });

  test("an existing target is kept and the copy fails", async () => {
    const s = setUp();
    await Bun.write(join(s.to, "mine.txt"), "mine\n");
    const result = await createCheckoutCopier({ exec: { env: s.env } }).copy(s.worktree, s.to);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "failed", message: expect.stringMatching(/^place copy failed \(E[A-Z]+\)$/) },
    });
    expect(readdirSync(s.to)).toEqual(["mine.txt"]);
    expect(existsSync(`${s.to}.partial`)).toBe(false);
  });
});
