import { noopLogger } from "@livespec/contracts/fakes";
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GitCli, bunCommandRunner, type CommandRunner } from "../src/index.ts";
import { recordingLogger } from "./support/recording.ts";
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
  const holds = async (
    commitSha: string,
    head: string,
    git = new GitCli({ logger: noopLogger, env }),
  ) => {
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
    const answer = await new GitCli({ logger: noopLogger, env: w.env }).containsWork(
      linked,
      "main",
      "HEAD",
    );
    expect(answer).toEqual({ ok: true, value: true });
  });
});

/**
 * `b1` adds `added.txt` and changes line 5 of `a.txt`, `b2` changes that line again; both are on
 * branch `y`, and `main` is still at the first commit.
 */
function sameLineWorld() {
  const w = world();
  w.run("checkout", "-q", "-b", "y", "main");
  w.write("a.txt", lines([5, "b1"]));
  w.write("added.txt", "added\n");
  const b1 = w.commit("b1");
  w.write("a.txt", lines([5, "b2"]));
  const b2 = w.commit("b2");
  w.run("checkout", "-q", "main");
  /** Rebases `y` onto `main` as a forge does, without the commits that `main` already has. */
  const rebase = () => {
    w.run("checkout", "-q", "--detach", "y");
    w.run("rebase", "-q", "main");
    const top = w.run("rev-parse", "HEAD");
    w.run("checkout", "-q", "main");
    w.run("merge", "-q", "--ff-only", top);
    return top;
  };
  /** Commits the working folder with the author, the author time and the subject of `like`. */
  const commitLike = (like: string) => {
    w.run("add", "-A");
    w.run("commit", "-q", "-C", like);
    return w.run("rev-parse", "HEAD");
  };
  /** A commit on top of `y` for every way to go on; none of them was merged. */
  const lateHeads = () => {
    const late = {
      edit: () => w.write("a.txt", lines([5, "late"])),
      add: () => w.write("late.txt", "late\n"),
      deletion: () => rmSync(join(w.dir, "added.txt")),
      "undo the last": () => w.run("revert", "--no-edit", b2),
      "undo the first": () => {
        w.run("revert", "--no-edit", b2);
        w.run("revert", "--no-edit", b1);
        w.write("a.txt", lines([5, "b2"]));
      },
      "undo both": () => {
        w.run("revert", "--no-edit", b2);
        w.run("revert", "--no-edit", b1);
      },
    };
    return Object.entries(late).map(([name, change]) => {
      w.run("checkout", "-q", "--detach", "y");
      change();
      return { name, head: w.commit(name) };
    });
  };
  /** Which of the branch head and the later heads `merged` holds. */
  const heldBy = async (merged: string) => {
    const held = (await w.holds(merged, b2)) ? ["b2"] : [];
    for (const { name, head } of lateHeads()) if (await w.holds(merged, head)) held.push(name);
    return held;
  };
  return { ...w, b1, b2, rebase, commitLike, heldBy };
}

describe("GitCli containsWork recognises rebased commits with another patch", () => {
  test.each([2, 3, 7, 8])("main changed line %d, near the line of the branch", async (line) => {
    const w = sameLineWorld();
    w.write("a.txt", lines([line, "main"]));
    w.commit("main moved");
    expect(await w.heldBy(w.rebase())).toEqual(["b2"]);
  });

  test("main renamed the file", async () => {
    const w = sameLineWorld();
    w.run("mv", "a.txt", "moved.txt");
    w.commit("rename");
    expect(await w.heldBy(w.rebase())).toEqual(["b2"]);
  });

  test("main renamed the file and changed a line near", async () => {
    const w = sameLineWorld();
    w.run("mv", "a.txt", "moved.txt");
    w.write("moved.txt", lines([7, "main"]));
    w.commit("rename");
    expect(await w.heldBy(w.rebase())).toEqual(["b2"]);
  });

  test("the rebased commits came in with a merge commit", async () => {
    const w = sameLineWorld();
    w.write("a.txt", lines([7, "main"]));
    const main = w.commit("main moved");
    const top = w.rebase();
    w.run("reset", "-q", "--hard", main);
    w.run("merge", "-q", "--no-ff", "-m", "rebased", top);
    expect(await w.heldBy(w.run("rev-parse", "HEAD"))).toEqual(["b2"]);
  });
});

describe("GitCli containsWork with a commit on main that looks like one of the branch", () => {
  test("a cherry-pick of b1 before a rebase", async () => {
    const w = sameLineWorld();
    w.write("a.txt", lines([7, "main"]));
    w.commit("main moved");
    w.run("cherry-pick", w.b1);
    expect(await w.heldBy(w.rebase())).toEqual(["b2"]);
  });

  test("a cherry-pick of a commit of the branch before a squash", async () => {
    const w = sameLineWorld();
    w.run("checkout", "-q", "y");
    w.write("third.txt", "third\n");
    const b3 = w.commit("b3");
    w.run("checkout", "-q", "main");
    w.run("cherry-pick", b3);
    const merged = w.land.squash(b3);
    expect([await w.holds(merged, b3), await w.holds(merged, w.b1)]).toEqual([true, false]);
    w.run("checkout", "-q", "--detach", b3);
    rmSync(join(w.dir, "third.txt"));
    expect(await w.holds(`${merged}^`, w.commit("late"))).toBe(false);
  });

  test("another commit of the same author, time and subject below the rebased ones", async () => {
    const w = sameLineWorld();
    w.write("other.txt", "other\n");
    w.commitLike(w.b1);
    expect(await w.heldBy(w.rebase())).toEqual(["b2"]);
  });

  test("another commit of the same author, time and subject alone holds nothing", async () => {
    const w = sameLineWorld();
    w.write("other.txt", "other\n");
    const other = w.commitLike(w.b2);
    expect(await w.heldBy(other)).toEqual([]);
    expect(await w.holds(other, w.b1)).toBe(false);
  });

  test("a cherry-pick with more in it hides the work instead of vouching for it", async () => {
    const w = sameLineWorld();
    w.run("cherry-pick", "--no-commit", w.b1);
    w.write("other.txt", "other\n");
    w.commitLike(w.b1);
    expect(await w.heldBy(w.rebase())).toEqual([]);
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
    const git = new GitCli({ logger: noopLogger, env: { ...w.env, ...arrange(w) } });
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

  test.skipIf(process.getuid?.() === 0)(
    "a folder that cannot be removed is logged and does not replace the answer",
    async () => {
      const w = world();
      w.moveMain();
      const merged = w.land.squash(w.c2);
      const locked: string[] = [];
      const runner: CommandRunner = async (args, opts) => {
        const result = await bunCommandRunner(args, opts);
        if (args[0] !== "merge-tree") return result;
        const folder = join(opts.cwd ?? "", "locked");
        mkdirSync(folder);
        writeFileSync(join(folder, "file"), "");
        chmodSync(folder, 0o000);
        locked.push(folder);
        return result;
      };
      const logger = recordingLogger();
      try {
        expect(await w.holds(merged, w.c2, new GitCli({ logger, env: w.env, runner }))).toBe(true);
        expect(locked).toHaveLength(1);
        expect(logger.entries).toEqual([
          {
            level: "warn",
            msg: "merge check folder not removed",
            fields: { code: expect.any(String) },
          },
        ]);
      } finally {
        for (const folder of locked) {
          chmodSync(folder, 0o755);
          rmSync(dirname(folder), { recursive: true });
        }
      }
    },
  );

  test.each([
    ["another exit code", { code: 128, stdout: "", stderr: "fatal: broken" }],
    ["exit code 1 without a tree", { code: 1, stdout: "", stderr: "not something we can merge" }],
  ])("%s is an error, not an answer", async (_name, reply) => {
    const w = world();
    w.moveMain();
    const merged = w.land.squash(w.c1);
    const { runner, folders } = failingMerge(reply);
    const answer = await new GitCli({ logger: noopLogger, env: w.env, runner }).containsWork(
      w.dir,
      merged,
      w.c2,
    );
    expect(answer.ok ? "ok" : answer.error.code).toBe("failed");
    const [folder = ""] = folders;
    expect(folder.split("/").some(isScratch)).toBe(true);
    expect(existsSync(folder)).toBe(false);
    expect(readdirSync(w.dir)).not.toContain(".livespec");
  });
});

describe("GitCli containsWork never takes a failure for an unknown commit", () => {
  const codeOf = async (git: GitCli, dir: string, commit: string, head: string) => {
    const answer = await git.containsWork(dir, commit, head);
    return answer.ok ? String(answer.value) : answer.error.code;
  };
  const UNKNOWN = "1".repeat(40);

  /** Every git call of a check, by position; the version probe is left out. */
  const countCalls = async (w: ReturnType<typeof world>, merged: string) => {
    let calls = 0;
    const runner: CommandRunner = async (args, opts) => {
      if (args[0] !== "--version") calls += 1;
      return bunCommandRunner(args, opts);
    };
    expect(
      await w.holds(merged, w.c2, new GitCli({ logger: noopLogger, env: w.env, runner })),
    ).toBe(true);
    return calls;
  };

  test.each([
    ["killed", { code: 137, stdout: "", stderr: "", timedOut: false }],
    ["stopped without a code", { code: null, stdout: "", stderr: "", timedOut: false }],
    ["timed out", { code: null, stdout: "", stderr: "", timedOut: true }],
    [
      "refused with words of an unknown commit",
      { code: 128, stdout: "", stderr: "fatal: Not a valid commit name", timedOut: false },
    ],
    [
      "refused with words of an unknown repository",
      { code: 128, stdout: "", stderr: "fatal: not a git repository", timedOut: false },
    ],
  ])("a git that is %s at any call", async (_name, reply) => {
    const w = world();
    w.moveMain();
    const merged = w.land.rebase(w.c2);
    const total = await countCalls(w, merged);
    expect(total).toBeGreaterThan(6);
    for (let failing = 1; failing <= total; failing++) {
      let calls = 0;
      const runner: CommandRunner = async (args, opts) => {
        if (args[0] !== "--version") calls += 1;
        return calls === failing ? reply : bunCommandRunner(args, opts);
      };
      const git = new GitCli({ logger: noopLogger, env: w.env, runner });
      expect([failing, await codeOf(git, w.dir, merged, w.c2)]).toEqual([failing, "failed"]);
    }
  });

  test.each(["commit", "head"] as const)("a damaged object of the %s", async (which) => {
    const w = world();
    w.moveMain();
    const merged = w.land.squash(w.c2);
    const sha = which === "commit" ? merged : w.c2;
    const file = join(w.dir, ".git", "objects", sha.slice(0, 2), sha.slice(2));
    chmodSync(file, 0o644);
    writeFileSync(file, "garbage");
    expect(await codeOf(new GitCli({ logger: noopLogger, env: w.env }), w.dir, merged, w.c2)).toBe(
      "failed",
    );
  });

  test("a damaged pack", async () => {
    const w = world();
    w.moveMain();
    const merged = w.land.squash(w.c2);
    w.run("repack", "-adq");
    const packs = join(w.dir, ".git", "objects", "pack");
    for (const name of readdirSync(packs).filter((n) => n.endsWith(".pack"))) {
      chmodSync(join(packs, name), 0o644);
      writeFileSync(join(packs, name), "");
    }
    expect(await codeOf(new GitCli({ logger: noopLogger, env: w.env }), w.dir, merged, w.c2)).toBe(
      "failed",
    );
  });

  test("a parent that is missing below the head", async () => {
    const w = world();
    w.moveMain();
    const merged = w.land.squash(w.c2);
    rmSync(join(w.dir, ".git", "objects", w.c1.slice(0, 2), w.c1.slice(2)));
    expect(await codeOf(new GitCli({ logger: noopLogger, env: w.env }), w.dir, merged, w.c2)).toBe(
      "failed",
    );
  });

  test.each(["", "warning: unable to access '/home/x/.config/git/config'\n"])(
    "an unknown commit is still not-found when git prints %j",
    async (noise) => {
      const w = world();
      const runner: CommandRunner = async (args, opts) => {
        const result = await bunCommandRunner(args, opts);
        return { ...result, stderr: noise + result.stderr };
      };
      const git = new GitCli({ logger: noopLogger, env: w.env, runner });
      expect(await codeOf(git, w.dir, UNKNOWN, w.c1)).toBe("not-found");
      expect(await codeOf(git, w.dir, w.c1, UNKNOWN)).toBe("not-found");
    },
  );
});
