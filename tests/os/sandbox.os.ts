/**
 * The real OS sandbox (`nono` on macOS and Linux). `task test:macos` runs it;
 * `bun test` does not discover `.os.ts` files. Every refusal is judged by the exit code and by the
 * state of the target, never by the wording of an error.
 */
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import { createCheckoutCopier } from "@livespec/repo-git";
import { bunSpawner, createAgentSandbox } from "@livespec/session-pool/acp";
import { listGitConfigFiles } from "../../packages/session-pool/src/sandbox/host-paths.ts";
import {
  gitSync,
  isolatedGitEnv,
  withoutGitEnv,
} from "../../packages/repo-git/tests/support/temp.ts";

/** Ignored by git and outside the temporary folders, which the sandbox leaves writable. */
const FIXTURES = join(import.meta.dir, "../../.task/os-tests");
mkdirSync(FIXTURES, { recursive: true });
const made: string[] = [];

/** A new empty folder, as its real path, removed after the test. */
function fixtureFolder(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(FIXTURES, prefix)));
  made.push(dir);
  return dir;
}

const dataDir = realpathSync(mkdtempSync(join(FIXTURES, "sandbox-")));
const sandbox = createAgentSandbox({ dataDir });
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

/** A new folder below `/tmp`, which the sandbox leaves writable; removed after the test. */
function temporaryFolder(): string {
  const dir = realpathSync(mkdtempSync("/tmp/livespec-os-"));
  made.push(dir);
  return dir;
}

/** `home` holds the projects root, the data directory and an unlocked folder. */
function makeFixture() {
  // A space and a non-ASCII letter, as in `Application Support`.
  const base = fixtureFolder("sandbox é ");
  const home = join(base, "home");
  const projects = join(home, "projects");
  const app = join(projects, "acme/app");
  const other = join(projects, "acme/other");
  const data = join(home, "data");
  const outside = join(home, "outside");
  const temporary = temporaryFolder();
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
  const confinement: SessionConfinement = {
    lockedPaths: [projects, data],
    scratch,
    tmp,
    writablePaths: [],
    writableFiles: [],
  };
  return {
    base,
    env,
    home,
    projects,
    app,
    other,
    data,
    outside,
    temporary,
    scratch,
    otherScratch,
    checkout,
    sibling,
    confinement,
  };
}

let f: ReturnType<typeof makeFixture>;
/** Ends what a test left running, also when the test failed. */
let stops: (() => Promise<void>)[] = [];
beforeEach(() => {
  f = makeFixture();
});
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Ends a sandboxed command that hangs; `spawnSync` blocks the test's own time limit. */
const SPAWN_LIMIT_MS = 30_000;

const sandboxEnv = (tmp: string) => ({
  ...withoutGitEnv(process.env),
  ...f.env,
  TMPDIR: tmp,
  TMP: tmp,
  TEMP: tmp,
});

const wrap = (command: string, args: readonly string[], confinement: SessionConfinement) =>
  sandbox.wrap({ command, args, path: process.env.PATH ?? "" }, confinement, NO_ACCESS);

const NO_ACCESS = { write: [], writeFiles: [], read: [], keychain: false };

/** Runs a shell script in the sandbox; paths come in as `$1`, `$2`, never as script text. */
async function sandboxed(
  script: string,
  args: readonly string[],
  o: { cwd?: string; confinement?: SessionConfinement } = {},
) {
  const confinement = o.confinement ?? f.confinement;
  const { tmp } = confinement;
  const wrapped = await wrap("/bin/sh", ["-c", script, "sh", ...args], confinement);
  const proc = Bun.spawnSync([wrapped.command, ...wrapped.args], {
    cwd: o.cwd ?? f.scratch,
    env: sandboxEnv(tmp),
    stdout: "pipe",
    stderr: "pipe",
    timeout: SPAWN_LIMIT_MS,
  });
  await wrapped.release();
  return { code: proc.exitCode, stdout: proc.stdout.toString() };
}

/** The command ran to its end and failed; a killed or hung command proves nothing. */
const isRefusal = (code: number | null) => typeof code === "number" && code !== 0;

const read = (path: string) => readFileSync(path, "utf8");
const WRITE = 'printf hi > "$1"';

/** The write fails and `target` keeps its content, or stays missing. */
async function expectWriteRefused(target: string, confinement?: SessionConfinement) {
  const content = () => (existsSync(target) ? read(target) : null);
  const before = content();
  const { code } = await sandboxed(WRITE, [target], confinement ? { confinement } : {});
  expect({ target, refused: isRefusal(code), content: content() }).toEqual({
    target,
    refused: true,
    content: before,
  });
}

async function expectWritable(target: string, confinement?: SessionConfinement) {
  const { code } = await sandboxed(WRITE, [target], confinement ? { confinement } : {});
  expect({ target, code }).toEqual({ target, code: 0 });
  expect(read(target)).toBe("hi");
}

/** `mv` falls back to copy and delete across mounts, so the rename is the system call itself. */
async function rename(from: string, to: string): Promise<number | null> {
  const script =
    'FROM="$2" TO="$3" "$1" -e \'require("node:fs").renameSync(process.env.FROM, process.env.TO)\'';
  return (await sandboxed(script, [process.execPath, from, to])).code;
}

async function expectRenameRefused(folder: string, to: string) {
  const code = await rename(folder, to);
  // The folder is where it was, and nothing appeared under the new name.
  const found = { refused: isRefusal(code), stays: existsSync(folder), moved: existsSync(to) };
  expect({ folder, ...found }).toEqual({ folder, refused: true, stays: true, moved: false });
}

test("the check passes on this host", async () => {
  expect(await sandbox.check()).toEqual({ ok: true });
});

test("Shell write is refused", async () => {
  const file = join(f.checkout, "README.md");
  const moved = join(f.checkout, "moved.md");
  const link = join(f.scratch, "link");
  const hard = join(f.scratch, "hard");
  await expectWriteRefused(join(f.checkout, "smoke.txt"));
  const attempts: [string, string[]][] = [
    ['rm "$1"', [file]],
    ['mv "$1" "$2"', [file, moved]],
    ['ln -s "$1" "$2" && printf hi > "$2"', [file, link]],
    ['ln "$1" "$2" && printf hi > "$2"', [file, hard]],
  ];
  for (const [script, args] of attempts) {
    const { code } = await sandboxed(script, args);
    expect({
      script,
      refused: isRefusal(code),
      content: read(file),
      moved: existsSync(moved),
    }).toEqual({
      script,
      refused: true,
      content: "# seed\n",
      moved: false,
    });
  }
});

test("Reviewer writes through the shell", async () => {
  const { code } = await sandboxed("printf hi > smoke.txt", [], { cwd: f.checkout });
  expect(isRefusal(code)).toBe(true);
  expect(existsSync(join(f.checkout, "smoke.txt"))).toBe(false);
});

test("Child processes are covered", async () => {
  const script = 'TARGET="$2" "$1" -e \'await Bun.write(process.env.TARGET, "hi")\'';
  const target = join(f.checkout, "child.txt");
  const control = join(f.scratch, "child.txt");
  // The same child writes where it may, so the refusal is the lock and not a child that never ran.
  expect((await sandboxed(script, [process.execPath, control])).code).toBe(0);
  expect(read(control)).toBe("hi");
  expect(isRefusal((await sandboxed(script, [process.execPath, target])).code)).toBe(true);
  expect(existsSync(target)).toBe(false);
});

test("Reading and other writes work", async () => {
  const written = join(f.temporary, "note.txt");
  const script = 'cat README.md && git status --porcelain && printf hi > "$1"';
  const { code, stdout } = await sandboxed(script, [written], { cwd: f.checkout });
  expect(code).toBe(0);
  expect(stdout).toContain("# seed");
  expect(read(written)).toBe("hi");
});

test("Every checkout is locked", async () => {
  for (const folder of [f.checkout, f.sibling, f.app, join(f.app, ".git"), f.other]) {
    await expectWriteRefused(join(folder, "smoke.txt"));
  }
});

test("Data directory is locked", async () => {
  await expectWriteRefused(join(f.data, "livespec.db"));
});

test("Another session's scratch is locked", async () => {
  await expectWriteRefused(join(f.otherScratch, "tmp/smoke.txt"));
});

test("Renaming a parent does not open the lock", async () => {
  // The same call succeeds where it may, so a refusal is the lock.
  const free = join(f.confinement.tmp, "free");
  mkdirSync(free);
  expect(await rename(free, `${free}.moved`)).toBe(0);
  for (const folder of [f.home, f.base, f.projects]) {
    await expectRenameRefused(folder, `${folder}.moved`);
  }
  // A target that is writable: only the rule that pins the scratch folder refuses this one.
  await expectRenameRefused(f.scratch, join(f.temporary, "moved-scratch"));
});

test("Root given through a symbolic link", async () => {
  const link = join(f.home, "linked-projects");
  symlinkSync(f.projects, link);
  const confinement = { ...f.confinement, lockedPaths: [realpathSync(link), f.data] };
  await expectWriteRefused(join(f.checkout, "smoke.txt"), confinement);
  await expectWriteRefused(join(link, "acme/app/smoke.txt"), confinement);
});

test("Temporary files go to the scratch folder", async () => {
  expect((await sandboxed('printf hi > "$TMPDIR/x"', [])).code).toBe(0);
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
  expect((await sandboxed(script, [], { cwd: work })).code).toBe(0);
  expect(gitSync(work, f.env, "log", "-1", "--format=%s %D")).toContain("new HEAD -> feature");
  expect(clone()).toEqual(before);
  expect(existsSync(join(f.checkout, "new.txt"))).toBe(false);
});

test("a data directory inside the projects root keeps only the scratch folder writable", async () => {
  const data = join(f.projects, "data");
  mkdirSync(data);
  writeFileSync(join(data, "livespec.db"), "db\n");
  const confinement = { ...f.confinement, lockedPaths: [f.projects, data] };
  await expectWriteRefused(join(data, "livespec.db"), confinement);
  await expectWritable(join(f.scratch, "x"), confinement);
});

test("a projects root inside the data directory keeps only the scratch folder writable", async () => {
  const confinement = { ...f.confinement, lockedPaths: [f.projects, f.home] };
  await expectWriteRefused(join(f.checkout, "smoke.txt"), confinement);
  await expectWriteRefused(join(f.outside, "smoke.txt"), confinement);
  await expectWritable(join(f.scratch, "x"), confinement);
});

test.skipIf(process.platform !== "darwin")("ps runs", async () => {
  expect((await sandboxed("ps -p 1", [])).code).toBe(0);
});

test("a linked git configuration and .config folder are read, not written", async () => {
  const dotfiles = join(f.base, "dotfiles");
  mkdirSync(join(dotfiles, "config/git"), { recursive: true });
  writeFileSync(join(dotfiles, "gitconfig"), "[user]\n\tname = linked\n");
  writeFileSync(join(dotfiles, "config/git/config"), "[user]\n\temail = below@example.test\n");
  symlinkSync(join(dotfiles, "gitconfig"), join(f.home, ".gitconfig"));
  symlinkSync(join(dotfiles, "config"), join(f.home, ".config"));
  const env = { PATH: process.env.PATH ?? "", HOME: f.home };
  const linked = createAgentSandbox({
    dataDir,
    home: f.home,
    gitConfigFiles: () => listGitConfigFiles(env),
  });
  const script = [
    "git config user.name",
    "git config user.email",
    "git status --porcelain",
    'printf hi >> "$HOME/.gitconfig"',
  ].join(" && ");
  const wrapped = await linked.wrap(
    { command: "/bin/sh", args: ["-c", script], path: env.PATH },
    f.confinement,
    NO_ACCESS,
  );
  const proc = Bun.spawnSync([wrapped.command, ...wrapped.args], {
    cwd: f.checkout,
    env: { ...env, TMPDIR: f.confinement.tmp },
    stdout: "pipe",
    stderr: "pipe",
    timeout: SPAWN_LIMIT_MS,
  });
  await wrapped.release();
  expect({ stdout: proc.stdout.toString(), refused: isRefusal(proc.exitCode) }).toEqual({
    stdout: "linked\nbelow@example.test\n",
    refused: true,
  });
  expect(read(join(dotfiles, "gitconfig"))).toBe("[user]\n\tname = linked\n");
});

/** A sandbox whose home folder is the fixture's. */
const sandboxAtHome = () =>
  createAgentSandbox({ dataDir, home: f.home, gitConfigFiles: async () => [] });

const stateAccess = { ...NO_ACCESS, write: ["~/.claude"] };

test("a state folder that leads into the projects is not opened", async () => {
  const state = join(f.checkout, "state");
  mkdirSync(state);
  symlinkSync(state, join(f.home, ".claude"));
  const wrapping = sandboxAtHome().wrap(
    { command: "/bin/sh", args: ["-c", 'echo x > "$1"', "sh", join(state, "x")], path: "" },
    f.confinement,
    stateAccess,
  );
  const reason = await wrapping.then(
    () => "wrapped",
    (error: unknown) => String(error),
  );
  expect(reason).toContain("state folder lies in a locked folder");
  expect(existsSync(join(state, "x"))).toBe(false);
});

test("a linked state folder is written through its link name", async () => {
  const state = join(f.base, "dotfiles/claude");
  mkdirSync(state, { recursive: true });
  symlinkSync(state, join(f.home, ".claude"));
  const wrapped = await sandboxAtHome().wrap(
    {
      command: "/bin/sh",
      args: ["-c", 'echo x > "$1/w" && cat "$1/w"', "sh", join(f.home, ".claude")],
      path: "",
    },
    f.confinement,
    stateAccess,
  );
  const proc = Bun.spawnSync([wrapped.command, ...wrapped.args], {
    cwd: f.scratch,
    env: sandboxEnv(f.confinement.tmp),
    stdout: "pipe",
    stderr: "pipe",
    timeout: SPAWN_LIMIT_MS,
  });
  await wrapped.release();
  expect({ code: proc.exitCode, stdout: proc.stdout.toString() }).toEqual({
    code: 0,
    stdout: "x\n",
  });
  expect(read(join(state, "w"))).toBe("x\n");
});

test("the variables the daemon sets for an agent reach it", async () => {
  const set = {
    HOME: f.home,
    OPENCODE_CONFIG_CONTENT: '{"permission":{"edit":"ask"}}',
    PI_ACP_SENTRY_DSN: "https://k@example.test/1",
    ANTHROPIC_API_KEY: "key",
    NODE_EXTRA_CA_CERTS: "/ca.pem",
    TMPDIR: f.confinement.tmp,
  };
  const wrapped = await wrap("/usr/bin/env", [], f.confinement);
  const proc = Bun.spawnSync([wrapped.command, ...wrapped.args], {
    cwd: f.scratch,
    env: { PATH: process.env.PATH ?? "", ...set },
    stdout: "pipe",
    timeout: SPAWN_LIMIT_MS,
  });
  await wrapped.release();
  const lines = proc.stdout.toString().split("\n");
  for (const [name, value] of Object.entries(set)) expect(lines).toContain(`${name}=${value}`);
});

/** Appends to `counter` in its own folder for ever; a refused append leaves its code in `$REFUSED`. */
const WRITER = `
const { appendFileSync } = require("node:fs");
for (;;) {
  try { appendFileSync("counter", "."); }
  catch (error) { appendFileSync(process.env.REFUSED, error.code); }
  await Bun.sleep(10);
}`;
/** The agent: starts the writer outside its own process group and stays alive. */
const AGENT_WITH_WRITER = `
const writer = Bun.spawn([process.execPath, "-e", process.env.WRITER, process.env.MARKER], {
  cwd: process.env.SCRATCH, detached: true, stdio: ["ignore", "ignore", "ignore"],
});
await writer.exited;`;

/** Pids of the processes whose command line holds `marker`. */
function processesWith(marker: string): number[] {
  if (process.platform === "linux") {
    const commandLine = (pid: string) => {
      try {
        return read(`/proc/${pid}/cmdline`);
      } catch {
        return ""; // The process ended while the folder was listed.
      }
    };
    return readdirSync("/proc")
      .filter((name) => /^\d+$/.test(name) && commandLine(name).includes(marker))
      .map(Number);
  }
  const ps = Bun.spawnSync(["ps", "-axww", "-o", "pid=,command="], { timeout: SPAWN_LIMIT_MS });
  // A failed or hung `ps` must not read as "no such process".
  if (ps.exitCode !== 0) throw new Error(`ps failed with exit code ${ps.exitCode}`);
  return ps.stdout
    .toString()
    .split("\n")
    .filter((line) => line.includes(marker))
    .map((line) => Number.parseInt(line, 10));
}

/** Waits for a state another process produces; the test's time limit bounds it. */
async function until(done: () => boolean): Promise<void> {
  while (!done()) await Bun.sleep(5);
}

const sizeOf = (path: string) => (existsSync(path) ? statSync(path).size : 0);

/** A sandboxed agent, spawned as the daemon does, whose writer has left the process group. */
async function startWriter() {
  const refused = join(f.temporary, "refused");
  // ASCII, because `ps` escapes other letters in some locales; unique to this run.
  const marker = `livespec-writer-${crypto.randomUUID()}`;
  const wrapped = await wrap(process.execPath, ["-e", AGENT_WITH_WRITER], f.confinement);
  const agent = bunSpawner.spawn({
    command: wrapped.command,
    args: wrapped.args,
    cwd: f.scratch,
    env: {
      ...sandboxEnv(f.confinement.tmp),
      WRITER,
      SCRATCH: f.scratch,
      MARKER: marker,
      REFUSED: refused,
    },
  });
  stops.push(async () => {
    await agent.kill();
    for (const pid of processesWith(marker)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // It ended between the listing and the signal.
      }
    }
  });
  const counter = join(f.scratch, "counter");
  await until(() => sizeOf(counter) > 0);
  expect(processesWith(marker)).toHaveLength(1);
  return { counter, refused };
}

test.skipIf(process.platform !== "darwin")(
  "a process that left the group cannot write to a renamed scratch folder",
  async () => {
    const { refused } = await startWriter();
    const removed = `${f.scratch}.removing`;
    const moved = join(removed, "counter");
    renameSync(f.scratch, removed);
    const failed = () => existsSync(refused) && read(refused) !== "";
    const atRename = sizeOf(moved);
    await until(() => failed() || sizeOf(moved) > atRename + 50);
    expect(failed()).toBe(true);
    expect(read(refused)).toStartWith("EPERM");
    // A further refused attempt adds nothing.
    const last = sizeOf(moved);
    rmSync(refused);
    await until(failed);
    expect(sizeOf(moved)).toBe(last);
  },
);
