/**
 * The real OS sandbox (`sandbox-exec` on macOS, `bwrap` on Linux). `task test:macos` runs it;
 * `bun test` does not discover `.os.ts` files. Every refusal is judged by the exit code and by the
 * state of the target, never by the wording of an error.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import { createCheckoutCopier } from "@livespec/repo-git";
import { createAgentSandbox } from "@livespec/session-pool/acp";
import {
  cleanupTemp,
  gitSync,
  isolatedGitEnv,
  makeTemp,
  withoutGitEnv,
} from "../../packages/repo-git/tests/support/temp.ts";

const sandbox = createAgentSandbox();

/** `home` holds the projects root, the data directory and an unlocked folder. */
function makeFixture() {
  // A space and a non-ASCII letter, as in `Application Support`; `makeTemp` gives the real path.
  const base = makeTemp("sandbox é ");
  const home = join(base, "home");
  const projects = join(home, "projects");
  const app = join(projects, "acme/app");
  const other = join(projects, "acme/other");
  const data = join(home, "data");
  const outside = join(home, "outside");
  const scratchRoot = join(projects, ".livespec/0a1b2c3d");
  const scratch = join(scratchRoot, "session-1");
  const otherScratch = join(scratchRoot, "session-2");
  const tmp = join(scratch, "tmp");
  for (const dir of [app, other, data, outside, tmp, join(otherScratch, "tmp")]) {
    mkdirSync(dir, { recursive: true });
  }
  const env = isolatedGitEnv(base);
  for (const repo of [app, other]) {
    gitSync(repo, env, "init", "-q", "--initial-branch=main");
    writeFileSync(join(repo, "README.md"), "# seed\n");
    gitSync(repo, env, "add", "-A");
    gitSync(repo, env, "commit", "-q", "-m", "seed");
  }
  const worktree = (name: string) => {
    const path = join(app, ".worktrees", name);
    gitSync(app, env, "worktree", "add", "-q", "-b", `livespec/${name}`, path);
    return path;
  };
  const checkout = worktree("add-login");
  const sibling = worktree("add-login--form");
  writeFileSync(join(data, "livespec.db"), "db\n");
  const confinement: SessionConfinement = { lockedPaths: [projects, data], scratch, tmp };
  return {
    base,
    env,
    home,
    projects,
    app,
    other,
    data,
    outside,
    scratch,
    otherScratch,
    checkout,
    sibling,
    confinement,
  };
}

let f: ReturnType<typeof makeFixture>;
beforeEach(() => {
  f = makeFixture();
});
afterEach(cleanupTemp);

/** Runs a shell script in the sandbox; paths come in as `$1`, `$2`, never as script text. */
function sandboxed(
  script: string,
  args: readonly string[],
  o: { cwd?: string; confinement?: SessionConfinement } = {},
) {
  const confinement = o.confinement ?? f.confinement;
  const { tmp } = confinement;
  const wrapped = sandbox.wrap(
    { command: "/bin/sh", args: ["-c", script, "sh", ...args] },
    confinement,
  );
  const proc = Bun.spawnSync([wrapped.command, ...wrapped.args], {
    cwd: o.cwd ?? f.outside,
    env: { ...withoutGitEnv(process.env), ...f.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, stdout: proc.stdout.toString() };
}

const read = (path: string) => readFileSync(path, "utf8");
const WRITE = 'printf hi > "$1"';

/** The write fails and `target` keeps its content, or stays missing. */
function expectWriteRefused(target: string, confinement?: SessionConfinement): void {
  const content = () => (existsSync(target) ? read(target) : null);
  const before = content();
  const { code } = sandboxed(WRITE, [target], confinement ? { confinement } : {});
  expect({ target, refused: code !== 0, content: content() }).toEqual({
    target,
    refused: true,
    content: before,
  });
}

function expectWritable(target: string, confinement?: SessionConfinement): void {
  const { code } = sandboxed(WRITE, [target], confinement ? { confinement } : {});
  expect({ target, code }).toEqual({ target, code: 0 });
  expect(read(target)).toBe("hi");
}

function expectRenameRefused(folder: string): void {
  const moved = `${folder}.moved`;
  const { code } = sandboxed('mv "$1" "$2"', [folder, moved]);
  // The folder is where it was, and nothing appeared under the new name.
  const found = { refused: code !== 0, stays: existsSync(folder), moved: existsSync(moved) };
  expect({ folder, ...found }).toEqual({ folder, refused: true, stays: true, moved: false });
}

test("the check passes on this host", async () => {
  expect(await sandbox.check()).toEqual({ ok: true });
});

test("Shell write is refused", () => {
  const file = join(f.checkout, "README.md");
  const moved = join(f.checkout, "moved.md");
  const link = join(f.scratch, "link");
  const hard = join(f.scratch, "hard");
  expectWriteRefused(join(f.checkout, "smoke.txt"));
  const attempts: [string, string[]][] = [
    ['rm "$1"', [file]],
    ['mv "$1" "$2"', [file, moved]],
    ['ln -s "$1" "$2" && printf hi > "$2"', [file, link]],
    ['ln "$1" "$2" && printf hi > "$2"', [file, hard]],
  ];
  for (const [script, args] of attempts) {
    const { code } = sandboxed(script, args);
    expect({ script, refused: code !== 0, content: read(file), moved: existsSync(moved) }).toEqual({
      script,
      refused: true,
      content: "# seed\n",
      moved: false,
    });
  }
});

test("Reviewer writes through the shell", () => {
  const { code } = sandboxed("printf hi > smoke.txt", [], { cwd: f.checkout });
  expect(code).not.toBe(0);
  expect(existsSync(join(f.checkout, "smoke.txt"))).toBe(false);
});

test("Child processes are covered", () => {
  const script = 'TARGET="$2" "$1" -e \'await Bun.write(process.env.TARGET, "hi")\'';
  const target = join(f.checkout, "child.txt");
  const control = join(f.scratch, "child.txt");
  // The same child writes where it may, so the refusal is the lock and not a child that never ran.
  expect(sandboxed(script, [process.execPath, control]).code).toBe(0);
  expect(read(control)).toBe("hi");
  expect(sandboxed(script, [process.execPath, target]).code).not.toBe(0);
  expect(existsSync(target)).toBe(false);
});

test("Reading and other writes work", () => {
  const written = join(f.outside, "note.txt");
  const script = 'cat README.md && git status --porcelain && printf hi > "$1"';
  const { code, stdout } = sandboxed(script, [written], { cwd: f.checkout });
  expect(code).toBe(0);
  expect(stdout).toContain("# seed");
  expect(read(written)).toBe("hi");
});

test("Every checkout is locked", () => {
  for (const folder of [f.checkout, f.sibling, f.app, join(f.app, ".git"), f.other]) {
    expectWriteRefused(join(folder, "smoke.txt"));
  }
});

test("Data directory is locked", () => {
  expectWriteRefused(join(f.data, "livespec.db"));
});

test("Another session's scratch is locked", () => {
  expectWriteRefused(join(f.otherScratch, "tmp/smoke.txt"));
});

test("Renaming a parent does not open the lock", () => {
  for (const folder of [f.home, f.base, f.projects, f.scratch]) expectRenameRefused(folder);
});

test("Root given through a symbolic link", () => {
  const link = join(f.home, "linked-projects");
  symlinkSync(f.projects, link);
  const confinement = { ...f.confinement, lockedPaths: [realpathSync(link), f.data] };
  expectWriteRefused(join(f.checkout, "smoke.txt"), confinement);
  expectWriteRefused(join(link, "acme/app/smoke.txt"), confinement);
});

test("Temporary files go to the scratch folder", () => {
  expect(sandboxed('printf hi > "$TMPDIR/x"', []).code).toBe(0);
  expect(read(join(f.confinement.tmp, "x"))).toBe("hi");
});

test("Copy is writable and separate", async () => {
  const work = join(f.scratch, "work");
  const copied = await createCheckoutCopier({ exec: { env: f.env } }).copy(f.checkout, work);
  expect(copied).toEqual({ ok: true, value: undefined });
  const clone = () => ({
    refs: gitSync(f.app, f.env, "for-each-ref"),
    status: gitSync(f.checkout, f.env, "status", "--porcelain", "--branch"),
  });
  const before = clone();
  const script = [
    "printf hi > new.txt",
    "git add new.txt",
    "git commit -q -m new",
    "git checkout -q -b feature",
  ].join(" && ");
  expect(sandboxed(script, [], { cwd: work }).code).toBe(0);
  expect(gitSync(work, f.env, "log", "-1", "--format=%s %D")).toContain("new HEAD -> feature");
  expect(clone()).toEqual(before);
  expect(existsSync(join(f.checkout, "new.txt"))).toBe(false);
});

test("a data directory inside the projects root keeps only the scratch folder writable", () => {
  const data = join(f.projects, "data");
  mkdirSync(data);
  writeFileSync(join(data, "livespec.db"), "db\n");
  const confinement = { ...f.confinement, lockedPaths: [f.projects, data] };
  expectWriteRefused(join(data, "livespec.db"), confinement);
  expectWritable(join(f.scratch, "x"), confinement);
});

test("a projects root inside the data directory keeps only the scratch folder writable", () => {
  const confinement = { ...f.confinement, lockedPaths: [f.projects, f.home] };
  expectWriteRefused(join(f.checkout, "smoke.txt"), confinement);
  expectWriteRefused(join(f.outside, "smoke.txt"), confinement);
  expectWritable(join(f.scratch, "x"), confinement);
});

test.skipIf(process.platform !== "darwin")("ps runs", () => {
  expect(sandboxed("ps -p 1", []).code).toBe(0);
});
