import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GitCli, bunCommandRunner, type CommandRunner } from "../src/index.ts";
import { cleanupTemp, gitSync, isolatedGitEnv, makeTemp } from "./support/temp.ts";

afterAll(cleanupTemp);

const lines = (...changed: readonly (readonly [number, string])[]): string => {
  const all = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
  for (const [n, text] of changed) all[n - 1] = text;
  return `${all.join("\n")}\n`;
};

/** `a.txt` and `b.txt` on `main`; `c1` and `c2` on `x` change both ends of `a.txt`. */
function world(objectFormat = "sha1") {
  const root = makeTemp();
  const home = join(root, "home");
  const dir = join(root, "clone");
  mkdirSync(home);
  mkdirSync(dir);
  const env = isolatedGitEnv(home);
  const run = (...args: string[]) => gitSync(dir, env, ...args).trim();
  run("init", "-q", "--initial-branch=main", `--object-format=${objectFormat}`);
  const write = (path: string, text: string) => writeFileSync(join(dir, path), text);
  const commit = (message: string) => {
    run("add", "-A");
    run("commit", "-q", "--allow-empty", "-m", message);
    return run("rev-parse", "HEAD");
  };
  write("a.txt", lines());
  write("b.txt", "b\n");
  commit("seed");
  run("checkout", "-q", "-b", "x");
  write("a.txt", lines([1, "one"]));
  const c1 = commit("c1");
  write("a.txt", lines([1, "one"], [2, "two"]));
  write("new.txt", "new\n");
  const c2 = commit("c2");
  /** `main` edits the end of the file the branch edits, so a merge has to join both. */
  const moveMain = () => {
    run("checkout", "-q", "main");
    write("a.txt", lines([12, "twelve"]));
    return commit("main moved");
  };
  const land = {
    squash: (head: string) => {
      run("merge", "-q", "--squash", head);
      return commit("squashed");
    },
    merge: (head: string) => {
      run("merge", "-q", "--no-ff", "-m", "merged", head);
      return run("rev-parse", "HEAD");
    },
    rebase: (head: string) => {
      run("cherry-pick", `main..${head}`);
      return run("rev-parse", "HEAD");
    },
    "rebase-merge": (head: string) => {
      const main = run("rev-parse", "main");
      run("checkout", "-q", "--detach");
      run("cherry-pick", `${main}..${head}`);
      const top = run("rev-parse", "HEAD");
      run("checkout", "-q", "main");
      run("merge", "-q", "--no-ff", "-m", "rebased", top);
      return run("rev-parse", "HEAD");
    },
  } as const;
  const holds = async (commitSha: string, head: string, git = new GitCli({ env })) => {
    const answer = await git.containsWork(dir, commitSha, head);
    if (!answer.ok) throw new Error(`${answer.error.code}: ${answer.error.message}`);
    return answer.value;
  };
  return { root, home, dir, env, run, write, commit, c1, c2, moveMain, land, holds };
}

const KINDS = ["squash", "merge", "rebase", "rebase-merge"] as const;

describe("GitCli containsWork", () => {
  test.each(KINDS)("a %s of c1 holds c1 and not c2", async (kind) => {
    const w = world();
    w.moveMain();
    const merged = w.land[kind](w.c1);
    expect([await w.holds(merged, w.c1), await w.holds(merged, w.c2)]).toEqual([true, false]);
  });

  test.each(KINDS)("a %s of c2 holds both and no later edit, deletion or revert", async (kind) => {
    const w = world();
    w.moveMain();
    const merged = w.land[kind](w.c2);
    expect([await w.holds(merged, w.c1), await w.holds(merged, w.c2)]).toEqual([
      kind === "merge",
      true,
    ]);
    const late = {
      edit: () => w.write("a.txt", lines([1, "one"], [2, "2"])),
      add: () => w.write("late.txt", "late\n"),
      deletion: () => rmSync(join(w.dir, "new.txt")),
      revert: () => w.run("revert", "--no-edit", w.c2),
    };
    for (const [name, change] of Object.entries(late)) {
      w.run("checkout", "-q", "--detach", w.c2);
      change();
      expect([name, await w.holds(merged, w.commit(name))]).toEqual([name, false]);
    }
  });

  test("a rebase of a branch that merged main holds its work", async () => {
    const w = world();
    w.moveMain();
    w.run("checkout", "-q", "x");
    w.run("merge", "-q", "--no-edit", "main");
    w.write("a.txt", lines([1, "one"], [2, "two"], [3, "three"], [12, "twelve"]));
    const head = w.commit("c3");
    w.run("checkout", "-q", "main");
    for (const sha of [w.c1, w.c2, head]) w.run("cherry-pick", sha);
    const merged = w.run("rev-parse", "main");
    expect(await w.holds(merged, head)).toBe(true);
    w.run("checkout", "-q", "x");
    w.write("late.txt", "late\n");
    expect(await w.holds(merged, w.commit("late"))).toBe(false);
  });

  test("a renamed file on main does not hide the work", async () => {
    const w = world();
    w.run("checkout", "-q", "main");
    w.run("mv", "a.txt", "moved.txt");
    w.commit("rename");
    const merged = w.land.squash(w.c2);
    expect(await w.holds(merged, w.c2)).toBe(true);
    expect(await w.holds(w.run("rev-parse", `${merged}^`), w.c2)).toBe(false);
  });

  test("a repository with SHA-256 objects is read", async () => {
    const w = world("sha256");
    w.moveMain();
    const merged = w.land.squash(w.c1);
    expect([await w.holds(merged, w.c1), await w.holds(merged, w.c2)]).toEqual([true, false]);
  });

  test("a linked worktree, a branch and HEAD are read", async () => {
    const w = world();
    w.moveMain();
    w.land.squash(w.c2);
    const linked = join(w.root, "linked");
    w.run("worktree", "add", "-q", linked, "x");
    const answer = await new GitCli({ env: w.env }).containsWork(linked, "main", "HEAD");
    expect(answer).toEqual({ ok: true, value: true });
  });
});

describe("GitCli containsWork reads no configuration", () => {
  /** A rebase merge whose check needs both the pairs of `--cherry-mark` and a joined file. */
  const rebased = () => {
    const w = world();
    w.moveMain();
    return { ...w, merged: w.land.rebase(w.c2) };
  };
  type World = ReturnType<typeof rebased>;
  const HOSTILE = [
    ["merge.default", "binary"],
    ["merge.renames", "false"],
    ["merge.conflictStyle", "diff3"],
    ["diff.algorithm", "patience"],
    ["diff.orderFile", "/nonexistent"],
    ["diff.external", "false"],
  ] as const;

  const withConfig = (w: World, file: string) => {
    for (const [key, value] of HOSTILE) w.run("config", "--file", file, key, value);
  };

  test.each<[string, (w: World) => Record<string, string>]>([
    [
      "of the repository",
      (w) => {
        withConfig(w, join(w.dir, ".git", "config"));
        return {};
      },
    ],
    [
      "of the user",
      (w) => {
        withConfig(w, join(w.home, ".gitconfig"));
        return { GIT_CONFIG_GLOBAL: join(w.home, ".gitconfig") };
      },
    ],
    [
      "of the caller's environment",
      () => ({
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "merge.default",
        GIT_CONFIG_VALUE_0: "binary",
        GIT_CONFIG_PARAMETERS: "'merge.renames'='false'",
      }),
    ],
    [
      "in info/attributes",
      (w) => {
        writeFileSync(join(w.dir, ".git", "info", "attributes"), "*.txt -diff -merge\n");
        return {};
      },
    ],
    [
      "in the attributes of the user",
      (w) => {
        mkdirSync(join(w.home, ".config", "git"), { recursive: true });
        writeFileSync(join(w.home, ".config", "git", "attributes"), "*.txt -diff -merge\n");
        return {};
      },
    ],
    [
      "in .gitattributes of the worktree",
      (w) => {
        w.write(".gitattributes", "*.txt -diff -merge\n");
        return {};
      },
    ],
  ])("%s", async (_name, arrange) => {
    const w = rebased();
    const git = new GitCli({ env: { ...w.env, ...arrange(w) } });
    expect(await w.holds(w.merged, w.c2, git)).toBe(true);
  });

  test("a merge driver does not run", async () => {
    const w = rebased();
    const marker = join(w.root, "marker");
    const driver = join(w.root, "driver.sh");
    writeFileSync(driver, `#!/bin/sh\ntouch "${marker}"\n`);
    chmodSync(driver, 0o755);
    w.run("config", "merge.mine.driver", driver);
    writeFileSync(join(w.dir, ".git", "info", "attributes"), "*.txt merge=mine\n");
    expect(await w.holds(w.merged, w.c2)).toBe(true);
    expect(existsSync(marker)).toBe(false);
  });

  test("a replacement ref does not add work to the merge", async () => {
    const w = world();
    w.moveMain();
    const merged = w.land.squash(w.c1);
    w.run("checkout", "-q", "--detach", `${merged}^`);
    const fuller = w.land.squash(w.c2);
    w.run("replace", merged, fuller);
    expect(await w.holds(merged, w.c2)).toBe(false);
  });
});

describe("GitCli containsWork leaves nothing behind", () => {
  const isScratch = (name: string) => name.startsWith("livespec-merged-work-");

  test("refs, files, objects and the temporary folder are as before", async () => {
    const w = world();
    w.moveMain();
    const merged = w.land.squash(w.c1);
    const tmp = join(w.root, "tmp");
    mkdirSync(tmp);
    const seen = () => [
      w.run("for-each-ref"),
      w.run("status", "--porcelain"),
      w.run("count-objects", "-v"),
    ];
    const before = seen();
    expect(await w.holds(merged, w.c2)).toBe(false);
    expect(seen()).toEqual(before);
  });

  /** Answers `reply` instead of running `merge-tree`, and records the folders it was asked in. */
  const failingMerge = (reply: { code: number; stdout: string; stderr: string }) => {
    const folders: string[] = [];
    const runner: CommandRunner = async (args, opts) => {
      if (args[0] !== "merge-tree") return bunCommandRunner(args, opts);
      folders.push(opts.cwd ?? "");
      return { ...reply, timedOut: false };
    };
    return { runner, folders };
  };

  test.each([
    ["another exit code", { code: 128, stdout: "", stderr: "fatal: broken" }],
    ["exit code 1 without a tree", { code: 1, stdout: "", stderr: "not something we can merge" }],
  ])("%s is an error, not an answer", async (_name, reply) => {
    const w = world();
    w.moveMain();
    const merged = w.land.squash(w.c1);
    const { runner, folders } = failingMerge(reply);
    const answer = await new GitCli({ env: w.env, runner }).containsWork(w.dir, merged, w.c2);
    expect(answer.ok ? "ok" : answer.error.code).toBe("failed");
    const [folder = ""] = folders;
    expect(folder.split("/").some(isScratch)).toBe(true);
    expect(existsSync(folder)).toBe(false);
    expect(readdirSync(w.dir)).not.toContain(".livespec");
  });
});
