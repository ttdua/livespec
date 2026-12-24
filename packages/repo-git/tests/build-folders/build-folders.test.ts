import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  ensureFolderWithin,
  holdsGitData,
  makeFolderIn,
} from "../../src/build-folders/real-folders.ts";
import type { runProcess } from "../../src/git-cli/runner.ts";
import {
  bunCommandRunner,
  createBuildFolders,
  type BuildFolders,
  type CommandRunner,
} from "../../src/index.ts";
import { cleanupTemp, gitSync, isolatedGitEnv, makeTemp } from "../support/temp.ts";

afterEach(cleanupTemp);

type Files = Readonly<Record<string, string>>;

function write(root: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** A repository whose `tracked` files are committed; `ignored` files are written afterwards. */
function checkout(tracked: Files, ignored: Files = {}) {
  const home = makeTemp();
  const root = join(home, "worktree");
  mkdirSync(root);
  const env = isolatedGitEnv(home);
  const git = (...args: string[]) => gitSync(root, env, ...args);
  git("init", "-q", "--initial-branch=main");
  write(root, tracked);
  git("add", "-A", "-f");
  git("commit", "-q", "--allow-empty", "-m", "seed");
  write(root, ignored);
  return { home, root, env, git };
}

type Checkout = ReturnType<typeof checkout>;

/** Opens the build folders and checks that `git status` did not change. */
async function open(
  c: Checkout,
  extra: readonly string[] = [],
  folders: BuildFolders = createBuildFolders({ exec: { env: c.env } }),
) {
  const before = c.git("status", "--porcelain");
  const result = await folders.open(c.root, extra);
  expect(c.git("status", "--porcelain")).toBe(before);
  return {
    folders: result.folders.map((folder) => folder.slice(c.root.length + 1)).toSorted(),
    absolute: result.folders,
    refused: result.refused,
  };
}

function outsideFolder(c: Checkout): string {
  const outside = join(c.home, "outside");
  mkdirSync(outside);
  return outside;
}

describe("build folders of a worktree", () => {
  test("Ignored folders are opened", async () => {
    const c = checkout(
      { ".gitignore": "target/\n.svelte-kit/\nnode_modules/\n.env\n.husky/_/\n" },
      {
        "target/o": "o",
        ".svelte-kit/o": "o",
        "node_modules/a/index.js": "",
        ".env": "",
        ".husky/_/h": "",
      },
    );

    const result = await open(c);

    expect(result.folders).toEqual([".svelte-kit", "target"]);
    expect(result.absolute).toContain(join(c.root, "target"));
    expect(result.refused).toEqual([]);
  });

  test("Missing folder is created", async () => {
    const c = checkout({ ".gitignore": "target/\n", "apps/web/.gitignore": "/dist\n" });

    const result = await open(c);

    expect(result.folders).toEqual(["apps/web/dist", "target"]);
    expect(lstatSync(join(c.root, "target")).isDirectory()).toBe(true);
    expect(lstatSync(join(c.root, "apps/web/dist")).isDirectory()).toBe(true);
  });

  test("Names that may be files are not created", async () => {
    const c = checkout({ ".gitignore": "notes\n*.log/\n!keep/\n" });

    const result = await open(c);

    expect(result.folders).toEqual([]);
    expect(readdirSync(c.root).toSorted()).toEqual([".git", ".gitignore"]);
  });

  test("Folder that would stay locked is not created", async () => {
    const c = checkout({ ".gitignore": "node_modules/\n.husky/\n" });

    const result = await open(c);

    expect(result.folders).toEqual([]);
    expect(readdirSync(c.root).toSorted()).toEqual([".git", ".gitignore"]);
  });

  test("Folder with ignored files only", async () => {
    const c = checkout({ ".gitignore": "*.log\n" }, { "logs/a.log": "" });

    expect((await open(c)).folders).toEqual([]);
    expect((await open(c, ["logs"])).refused).toEqual([{ folder: "logs", reason: "not-ignored" }]);
  });

  test.each([
    ["answers an error", async () => ({ code: 128, stdout: "", stderr: "x", timedOut: false })],
    ["cannot be started", async () => Promise.reject(new Error("no git"))],
  ])("Git cannot list the folders: the listing %s", async (_name, failed) => {
    const c = checkout({ ".gitignore": "target/\ngen/\n" }, { "gen/o": "" });
    const runner: CommandRunner = (args, options) =>
      args[0] === "ls-files" ? failed() : bunCommandRunner(args, options);

    const result = await open(c, ["gen"], createBuildFolders({ exec: { env: c.env, runner } }));

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([{ folder: "gen", reason: "failed" }]);
    expect(existsSync(join(c.root, "target"))).toBe(false);
  });

  test("names every setting folder when the worktree is missing", async () => {
    const result = await createBuildFolders().open(join(makeTemp(), "gone"), ["gen"]);

    expect(result).toEqual({ folders: [], refused: [{ folder: "gen", reason: "failed" }] });
  });

  test("Setting cannot open the hooks folder", async () => {
    const c = checkout({ ".gitignore": ".husky/_/\n" }, { ".husky/_/pre-commit": "" });
    c.git("config", "core.hooksPath", ".husky/_");

    const result = await open(c, [".husky/_"]);

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([{ folder: ".husky/_", reason: "git-data" }]);
  });

  test.each(["out/hooks", "OUT/Hooks", "hooks-link"])(
    "leaves out a folder that holds the hooks folder %s",
    async (hooksPath) => {
      const c = checkout({ ".gitignore": "out/\nhooks-link\n" }, { "out/hooks/pre-commit": "" });
      symlinkSync("out/hooks", join(c.root, "hooks-link"));
      c.git("config", "core.hooksPath", hooksPath);

      const result = await open(c, ["out"]);

      expect(result.folders).toEqual([]);
      expect(result.refused).toEqual([{ folder: "out", reason: "git-data" }]);
    },
  );

  test("Folder with a tracked file stays locked", async () => {
    const c = checkout({ ".gitignore": "build/\n", "build/keep.txt": "keep" });

    const result = await open(c, ["build"]);

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([{ folder: "build", reason: "tracked-files" }]);
  });

  test("Linked build folder stays locked", async () => {
    const c = checkout({ ".gitignore": "target\n" });
    const outside = outsideFolder(c);
    symlinkSync(outside, join(c.root, "target"));

    const result = await open(c, ["target"]);

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([{ folder: "target", reason: "link" }]);
    expect(readdirSync(outside)).toEqual([]);
  });

  test("Linked build folder stays locked: a link as the parent of a missing folder", async () => {
    const c = checkout({ ".gitignore": "apps\napps/dist/\n" });
    const outside = outsideFolder(c);
    symlinkSync(outside, join(c.root, "apps"));

    const result = await open(c, ["apps/gen"]);

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([{ folder: "apps/gen", reason: "link" }]);
    expect(readdirSync(outside)).toEqual([]);
  });

  test("creates nothing behind a parent that becomes a link during the checks", async () => {
    const c = checkout({ ".gitignore": "gen/\n" }, { "apps/x/o": "" });
    write(c.root, { ".git/info/exclude": "apps/\n" });
    const outside = outsideFolder(c);
    const runner: CommandRunner = async (args, options) => {
      const result = await bunCommandRunner(args, options);
      if (args.at(-1) === ":(literal,icase)apps/gen/") {
        rmSync(join(c.root, "apps"), { recursive: true });
        symlinkSync(outside, join(c.root, "apps"));
      }
      return result;
    };

    const result = await createBuildFolders({ exec: { env: c.env, runner } }).open(c.root, [
      "apps/gen",
    ]);

    expect(result.refused).toEqual([{ folder: "apps/gen", reason: "link" }]);
    expect(result.folders).toEqual([join(c.root, "gen")]);
    expect(readdirSync(outside)).toEqual([]);
  });

  test("Setting opens a folder the rule leaves out", async () => {
    const c = checkout({ ".gitignore": "node_modules/\n", "src/a.ts": "" });

    const result = await open(c, ["node_modules/.cache", "src"]);

    expect(result.folders).toEqual(["node_modules/.cache"]);
    expect(result.refused).toEqual([{ folder: "src", reason: "not-ignored" }]);
  });

  test("refuses a setting folder that is a file or leaves the checkout", async () => {
    const c = checkout({ ".gitignore": "gen\n" }, { gen: "" });

    const result = await open(c, ["gen", "../up", "/abs", ".git/x", "a/.GIT"]);

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([
      { folder: "gen", reason: "not-a-folder" },
      { folder: "../up", reason: "failed" },
      { folder: "/abs", reason: "failed" },
      { folder: ".git/x", reason: "git-data" },
      { folder: "a/.GIT", reason: "git-data" },
    ]);
    expect(existsSync(join(c.home, "up"))).toBe(false);
  });

  test("does not open a folder by another spelling of its name", async () => {
    const c = checkout({ ".gitignore": "build/\n", "build/keep.txt": "" });
    c.git("config", "core.ignorecase", "true");

    const result = await open(c, ["BUILD"]);

    expect(result.folders).toEqual([]);
    expect(result.refused.map((refused) => refused.folder)).toEqual(["BUILD"]);
  });

  test("answers no folder inside another opened one", async () => {
    const c = checkout({ ".gitignore": "target/\n" });

    const result = await open(c, ["target/sub"]);

    expect(result.folders).toEqual(["target"]);
    expect(result.refused).toEqual([]);
  });

  test("leaves out a folder that holds a git repository", async () => {
    const c = checkout({ ".gitignore": "target/\ndist/\n" }, { "target/deps/lib/o": "" });
    gitSync(join(c.root, "target/deps/lib"), c.env, "init", "-q");

    const result = await open(c, ["target", "target/deps/lib/o2"]);

    expect(result.folders).toEqual(["dist"]);
    expect(result.refused).toEqual([
      { folder: "target", reason: "git-data" },
      { folder: "target/deps/lib/o2", reason: "git-data" },
    ]);
  });

  test("Folder inside a refused one", async () => {
    const c = checkout({ ".gitignore": "target/\n" }, { "target/other/o": "" });
    gitSync(join(c.root, "target/other"), c.env, "init", "-q");

    const result = await open(c, ["target/sub"]);

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([
      { folder: "target/sub", reason: "git-data" },
      { folder: "target", reason: "git-data" },
    ]);
    expect(existsSync(join(c.root, "target/sub"))).toBe(false);
  });

  test("Folder inside a refused one: the search of the outer folder fails", async () => {
    const c = checkout({ ".gitignore": "target/\ntarget/gen/\n" }, { "target/x/o": "" });
    chmodSync(join(c.root, "target/x"), 0o000);

    try {
      const result = await open(c, ["target/sub"]);

      expect(result.folders).toEqual([]);
      expect(result.refused).toEqual([
        { folder: "target/sub", reason: "failed" },
        { folder: "target", reason: "failed" },
      ]);
    } finally {
      chmodSync(join(c.root, "target/x"), 0o755);
    }
  });

  test("opens a folder inside one that git does not ignore", async () => {
    const c = checkout({ ".gitignore": "gen/\n", "src/a.ts": "" }, { "src/gen/o": "" });

    const result = await open(c, ["src"]);

    expect(result.folders).toEqual(["gen", "src/gen"]);
    expect(result.refused).toEqual([{ folder: "src", reason: "not-ignored" }]);
  });

  test("opens a folder inside one that holds a tracked file", async () => {
    const c = checkout({ ".gitignore": "build/\n", "build/keep.txt": "" });

    const result = await open(c, ["build/sub"]);

    expect(result.folders).toEqual(["build/sub"]);
  });

  test("finds an ignored folder inside an untracked folder that holds nothing else", async () => {
    const c = checkout({ ".gitignore": "cache/\n" }, { "tmp/cache/o": "", "a/b/cache/o": "" });

    expect((await open(c)).folders).toEqual(["a/b/cache", "cache", "tmp/cache"]);
  });

  test.skipIf(process.platform !== "darwin")(
    "refuses a setting folder spelled in another case than on disk",
    async () => {
      const c = checkout({ ".gitignore": "gen/\n" }, { "gen/o": "" });

      const result = await open(c, ["GEN"]);

      expect(result.folders).toEqual(["gen"]);
      expect(result.refused).toEqual([{ folder: "GEN", reason: "failed" }]);
    },
  );

  test("leaves out a folder whose name holds a control character", async () => {
    const c = checkout(
      { ".gitignore": "target/\nodd*/\n" },
      { "odd\nname/o": "", "odd\u007f/o": "", "target/o": "" },
    );

    const result = await open(c);

    expect(result.folders).toEqual(["target"]);
    expect(result.refused.toSorted((a, b) => a.folder.localeCompare(b.folder))).toEqual([
      { folder: "odd\u007f", reason: "failed" },
      { folder: "odd\nname", reason: "failed" },
    ]);
  });

  test("names a found folder that holds a git repository, after those of the setting", async () => {
    const c = checkout(
      { ".gitignore": "target/\ntarget/gen/\n", "src/a.ts": "" },
      { "target/tmp/repo/o": "" },
    );
    gitSync(join(c.root, "target/tmp/repo"), c.env, "init", "-q");

    const result = await open(c, ["src"]);

    expect(result.folders).toEqual([]);
    expect(result.refused).toEqual([
      { folder: "src", reason: "not-ignored" },
      { folder: "target", reason: "git-data" },
    ]);
  });

  test("names a found folder whose check fails", async () => {
    const c = checkout({ ".gitignore": "target/\n" }, { "target/x/o": "" });
    chmodSync(join(c.root, "target/x"), 0o000);

    try {
      expect((await open(c)).refused).toEqual([{ folder: "target", reason: "failed" }]);
    } finally {
      chmodSync(join(c.root, "target/x"), 0o755);
    }
  });

  test("is silent about found folders that stay closed in the ordinary way", async () => {
    const c = checkout(
      { ".gitignore": "build/\ndist\nout\n*.log\n", "build/keep.txt": "" },
      { dist: "", "logs/a.log": "" },
    );
    symlinkSync(outsideFolder(c), join(c.root, "out"));

    expect(await open(c)).toEqual({ folders: [], absolute: [], refused: [] });
  });

  test("is silent about a found folder that touches the hooks folder", async () => {
    const c = checkout({ ".gitignore": "out/\nout/hooks/sub/\n" }, { "out/hooks/pre-commit": "" });
    c.git("config", "core.hooksPath", "out/hooks");

    expect(await open(c)).toEqual({ folders: [], absolute: [], refused: [] });
  });

  test("opens nothing without a .gitignore", async () => {
    const c = checkout({ "src/a.ts": "" });

    expect((await open(c)).folders).toEqual([]);
  });

  test("opens nothing for the worktrees of a main clone", async () => {
    const c = checkout({ "src/a.ts": "" });
    write(c.root, { ".git/info/exclude": "/.worktrees/\n" });
    c.git("worktree", "add", "-q", "-b", "change/x", join(c.root, ".worktrees/x"));

    expect((await open(c)).folders).toEqual([]);
  });

  test("finds folders whose names start with a dash or hold spaces and non-ASCII letters", async () => {
    const c = checkout(
      { ".gitignore": "-x/\ndist é/\n", "apps/.gitignore": "-y/\n" },
      { "-x/o": "", "dist é/o": "" },
    );

    expect((await open(c)).folders).toEqual(["-x", "apps/-y", "dist é"]);
  });

  test("does not read a .gitignore that is a link or larger than 1 MiB", async () => {
    const c = checkout({ "a/.gitignore": "", "b/.gitignore": "" });
    write(c.home, { patterns: "gen/\n" });
    rmSync(join(c.root, "a/.gitignore"));
    symlinkSync(join(c.home, "patterns"), join(c.root, "a/.gitignore"));
    write(c.root, { "b/.gitignore": `gen/\n${"#".repeat(1024 * 1024)}\n` });

    expect((await open(c)).folders).toEqual([]);
  });
});

function fakeRun(end: { code: number | null; timedOut: boolean }) {
  const timeouts: number[] = [];
  const runner: typeof runProcess = async (_command, options) => {
    timeouts.push(options.timeoutMs);
    return { stdout: "", stderr: "", ...end };
  };
  return { runner, timeouts };
}

describe("real folders", () => {
  test("creates the missing segments of a path", async () => {
    const root = makeTemp();

    expect(await ensureFolderWithin(root, "-a/b é")).toBe(join(root, "-a/b é"));
  });

  test("finds no git data in a folder that a running build removed", async () => {
    expect(await holdsGitData(join(makeTemp(), "gone"))).toBe(false);
  });

  test("finds git data below a folder, but not behind a link", async () => {
    const repository = makeTemp();
    mkdirSync(join(repository, ".GIT"));
    const root = makeTemp();
    symlinkSync(repository, join(root, "link"));

    expect(await holdsGitData(repository)).toBe(true);
    expect(await holdsGitData(root)).toBe(false);
    expect(await holdsGitData(join(root, "link"))).toBe(false);
  });

  test("gives up on a git data search that runs into its timeout", async () => {
    const run = fakeRun({ code: null, timedOut: true });

    await expect(holdsGitData(makeTemp(), run.runner)).rejects.toThrow("search");
    expect(run.timeouts).toEqual([expect.any(Number)]);
  });

  test("bounds the creation of a folder by a timeout", async () => {
    const run = fakeRun({ code: null, timedOut: true });

    await makeFolderIn(makeTemp(), "new", run.runner);

    expect(run.timeouts).toEqual([expect.any(Number)]);
  });

  test("creates nothing when the parent is a link at the moment of creation", async () => {
    const root = makeTemp();
    const outside = makeTemp();
    symlinkSync(outside, join(root, "parent"));

    await makeFolderIn(join(root, "parent"), "new");

    expect(readdirSync(outside)).toEqual([]);
  });
});
