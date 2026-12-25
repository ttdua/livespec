/**
 * The real OS sandbox (`nono` on macOS and Linux). `task test:macos` runs it;
 * `bun test` does not discover `.os.ts` files. Every refusal is judged by the exit code and by the
 * state of the target, never by the wording of an error.
 */
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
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
import { homedir } from "node:os";
import { join } from "node:path";
import { idOf, type Logger, type SessionConfinement } from "@livespec/contracts";
import { createBuildFolders } from "@livespec/repo-git";
import { toolchainCaches } from "@livespec/session-pool";
import {
  bunSpawner,
  createAgentSandbox,
  type AgentProcess,
  type AgentSandbox,
} from "@livespec/session-pool/acp";
import {
  createSessionScratch,
  openableCaches,
  type ScratchOwner,
} from "@livespec/session-pool/server";
import { spawnConfined } from "../../packages/session-pool/src/acp/confined-spawn.ts";
import type { SandboxAccess } from "../../packages/session-pool/src/domain/sandbox-access.ts";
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

const silent: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

const dataDir = realpathSync(mkdtempSync(join(FIXTURES, "sandbox-")));
const sandbox = createAgentSandbox({ dataDir, env: process.env, logger: silent });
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

const wrap = (
  command: string,
  args: readonly string[],
  confinement: SessionConfinement,
  o: { sandbox?: AgentSandbox; access?: typeof NO_ACCESS } = {},
) =>
  (o.sandbox ?? sandbox).wrap(
    { command, args, path: process.env.PATH ?? "" },
    confinement,
    o.access ?? NO_ACCESS,
  );

const NO_ACCESS: SandboxAccess = { write: [], writeFiles: [], read: [], keychain: false };

/** Runs a shell script in the sandbox; paths come in as `$1`, `$2`, never as script text. */
async function sandboxed(
  script: string,
  args: readonly string[],
  o: {
    cwd?: string;
    confinement?: SessionConfinement;
    access?: SandboxAccess;
    /** Runs the command for the fixture's home folder instead of the user's. */
    atHome?: boolean;
  } = {},
) {
  const confinement = o.confinement ?? f.confinement;
  const { tmp } = confinement;
  const wrapped = await wrap("/bin/sh", ["-c", script, "sh", ...args], confinement, {
    ...(o.atHome ? { sandbox: sandboxAtHome() } : {}),
    ...(o.access ? { access: o.access } : {}),
  });
  const proc = Bun.spawnSync([wrapped.command, ...wrapped.args], {
    cwd: o.cwd ?? f.scratch,
    env: { ...sandboxEnv(tmp), ...(o.atHome ? { HOME: f.home } : {}) },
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
async function rename(
  from: string,
  to: string,
  o: Parameters<typeof sandboxed>[2] = {},
): Promise<number | null> {
  const script =
    'FROM="$2" TO="$3" "$1" -e \'require("node:fs").renameSync(process.env.FROM, process.env.TO)\'';
  return (await sandboxed(script, [process.execPath, from, to], o)).code;
}

async function expectRenameRefused(
  folder: string,
  to: string,
  o: Parameters<typeof sandboxed>[2] = {},
) {
  const code = await rename(folder, to, o);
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
    env,
    logger: silent,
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

test("Git reads its global ignore and attributes files", async () => {
  const dotfiles = join(f.base, "dotfiles");
  mkdirSync(join(f.home, ".config/git"), { recursive: true });
  mkdirSync(dotfiles);
  writeFileSync(join(f.home, ".gitconfig"), "[core]\n\tattributesFile = ~/attributes\n");
  writeFileSync(join(dotfiles, "attributes"), "*.md marked\n");
  symlinkSync(join(dotfiles, "attributes"), join(f.home, "attributes"));
  writeFileSync(join(f.home, ".config/git/ignore"), "*.swp\n");
  writeFileSync(join(f.checkout, "a.swp"), "");
  writeFileSync(join(f.checkout, "new.txt"), "");
  const env = { PATH: process.env.PATH ?? "", HOME: f.home, GIT_CONFIG_NOSYSTEM: "1" };
  const wrapped = await createAgentSandbox({ dataDir, home: f.home, env, logger: silent }).wrap(
    {
      command: "/bin/sh",
      args: ["-c", "git status --porcelain && git check-attr marked README.md"],
      path: env.PATH,
    },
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
  expect({ stdout: proc.stdout.toString(), stderr: proc.stderr.toString() }).toEqual({
    stdout: "?? new.txt\nREADME.md: marked: set\n",
    stderr: "",
  });
});

/** A sandbox whose home folder is the fixture's. */
const sandboxAtHome = () =>
  createAgentSandbox({
    dataDir,
    env: { ...process.env, HOME: f.home },
    home: f.home,
    gitConfigFiles: async () => [],
    logger: silent,
  });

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

/** Variables that load code into a program; `nono` keeps them from the agent. */
const DROPPED = {
  NODE_OPTIONS: "--no-warnings",
  NODE_PATH: "/nowhere",
  PYTHONPATH: "/nowhere",
  GOFLAGS: "-v",
  JAVA_TOOL_OPTIONS: "-Dx=1",
  LD_LIBRARY_PATH: "/nowhere",
  LD_PRELOAD: "",
  DYLD_LIBRARY_PATH: "/nowhere",
  DYLD_INSERT_LIBRARIES: "",
};
/** Run by the runtime, because macOS itself drops `DYLD_*` for system programs such as `env`. */
const PRINT_ENV = [
  "-e",
  "for (const [k, v] of Object.entries(process.env)) console.log(`${k}=${v}`)",
];

test("the variables the daemon sets for an agent reach it, the code-loading ones do not", async () => {
  const set = {
    HOME: f.home,
    OPENCODE_CONFIG_CONTENT: '{"permission":{"edit":"ask"}}',
    PI_ACP_SENTRY_DSN: "https://k@example.test/1",
    ANTHROPIC_API_KEY: "key",
    NODE_EXTRA_CA_CERTS: "/ca.pem",
    TMPDIR: f.confinement.tmp,
  };
  const env = { PATH: process.env.PATH ?? "", ...set, ...DROPPED };
  const printed = (command: readonly string[]) => {
    const proc = Bun.spawnSync([...command], {
      cwd: f.scratch,
      env,
      stdout: "pipe",
      timeout: SPAWN_LIMIT_MS,
    });
    return proc.stdout.toString().split("\n");
  };
  const names = Object.keys(DROPPED);
  const arrived = (lines: readonly string[]) =>
    names.filter((name) => lines.some((line) => line.startsWith(`${name}=`)));
  // Without the sandbox they all arrive, so their absence below is the sandbox's doing.
  expect(arrived(printed([process.execPath, ...PRINT_ENV]))).toEqual(names);
  const wrapped = await wrap(process.execPath, PRINT_ENV, f.confinement);
  const lines = printed([wrapped.command, ...wrapped.args]);
  await wrapped.release();
  for (const [name, value] of Object.entries(set)) expect(lines).toContain(`${name}=${value}`);
  expect(arrived(lines)).toEqual([]);
});

/**
 * Appends to `counter` in its own folder for ever; a refused append leaves its code in `$REFUSED`.
 * With `$FORBIDDEN`, it also tries to write that file each time and records that refusal instead.
 */
const WRITER = `
const { appendFileSync } = require("node:fs");
const { FORBIDDEN, REFUSED } = process.env;
for (;;) {
  try { appendFileSync("counter", "."); }
  catch (error) { appendFileSync(REFUSED, error.code); }
  if (FORBIDDEN) {
    try { appendFileSync(FORBIDDEN, "."); }
    catch (error) { appendFileSync(REFUSED, error.code); }
  }
  await Bun.sleep(10);
}`;
/** The agent: starts the writer outside its own process group and stays alive. */
const AGENT_WITH_WRITER = `
const writer = Bun.spawn([process.execPath, ...JSON.parse(process.env.WRITER), process.env.MARKER], {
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

/**
 * A sandboxed agent, spawned as the daemon does, whose writer (the runtime with `writer` as its
 * arguments) has left the process group. Both are killed after the test.
 */
async function startOutliving(
  writer: readonly string[],
  env: Record<string, string>,
  confinement: SessionConfinement,
): Promise<{ agent: AgentProcess; marker: string }> {
  // ASCII, because `ps` escapes other letters in some locales; unique to this run.
  const marker = `livespec-writer-${crypto.randomUUID()}`;
  const wrapped = await wrap(process.execPath, ["-e", AGENT_WITH_WRITER], confinement);
  const agent = bunSpawner.spawn({
    command: wrapped.command,
    args: wrapped.args,
    cwd: confinement.scratch,
    env: {
      ...sandboxEnv(confinement.tmp),
      ...env,
      WRITER: JSON.stringify(writer),
      SCRATCH: confinement.scratch,
      MARKER: marker,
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
  return { agent, marker };
}

async function startWriter(env: Record<string, string> = {}) {
  const refused = join(f.temporary, "refused");
  const { agent, marker } = await startOutliving(
    ["-e", WRITER],
    { ...env, REFUSED: refused },
    f.confinement,
  );
  const counter = join(f.scratch, "counter");
  await until(() => sizeOf(counter) > 0);
  expect(processesWith(marker)).toHaveLength(1);
  return { agent, marker, counter, refused };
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

test.skipIf(process.platform !== "linux")(
  "a process that left the group writes to its opened folders only",
  async () => {
    const forbidden = join(f.checkout, "smoke.txt");
    const { agent, marker, counter, refused } = await startWriter({ FORBIDDEN: forbidden });
    // The session ends; without a process namespace its writer lives on.
    await agent.kill();
    const atEnd = sizeOf(counter);
    await until(() => sizeOf(counter) > atEnd + 20 && sizeOf(refused) > 0);
    expect(processesWith(marker)).toHaveLength(1);
    expect(read(refused)).toStartWith("EACCES");
    expect(existsSync(forbidden)).toBe(false);
  },
);

test("Home folder is not writable", async () => {
  const target = join(realpathSync(homedir()), `.livespec-os-${crypto.randomUUID()}`);
  made.push(target);
  await expectWriteRefused(target);
  await expectWriteRefused(join(f.home, "new.txt"));
});

test("Unlisted home folder is not readable", async () => {
  const secrets = [join(f.home, ".ssh/config"), join(f.home, "notes/todo.txt")];
  for (const file of secrets) {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "secret\n");
  }
  // The same command reads a locked file, so a refusal is the missing grant.
  const control = await sandboxed('cat "$1"', [join(f.data, "livespec.db")], { atHome: true });
  expect(control).toEqual({ code: 0, stdout: "db\n" });
  for (const file of secrets) {
    const { code, stdout } = await sandboxed('cat "$1"', [file], { atHome: true });
    expect({ file, refused: isRefusal(code), stdout }).toEqual({ file, refused: true, stdout: "" });
  }
});

/** Content, mode and change times of one file. */
function fileState(path: string) {
  const { mode, mtimeMs } = statSync(path);
  return { content: read(path), mode, mtimeMs };
}

test.skipIf(process.platform !== "darwin")("File modes on macOS", async () => {
  const file = join(f.checkout, "README.md");
  const before = fileState(file);
  for (const script of ['chmod 777 "$1"', 'touch -t 200001010000 "$1"']) {
    const { code } = await sandboxed(script, [file]);
    expect({ script, refused: isRefusal(code), state: fileState(file) }).toEqual({
      script,
      refused: true,
      state: before,
    });
  }
});

// The accepted limit (nono #914): Landlock does not cover modes and times.
test.skipIf(process.platform !== "linux")(
  "Linux lets a session change modes and times",
  async () => {
    const file = join(f.checkout, "README.md");
    const { code } = await sandboxed('chmod 777 "$1" && touch -t 200001010000 "$1"', [file]);
    const { mode, mtimeMs, content } = fileState(file);
    expect({ code, mode: mode & 0o777, year: new Date(mtimeMs).getFullYear(), content }).toEqual({
      code: 0,
      mode: 0o777,
      year: 2000,
      content: "# seed\n",
    });
  },
);

const CLAUDE_JSON: SandboxAccess = { ...NO_ACCESS, writeFiles: ["~/.claude.json"] };

test("a writable file is written in place", async () => {
  const file = join(f.home, ".claude.json");
  writeFileSync(file, "{}");
  const o = { atHome: true, access: CLAUDE_JSON };
  expect((await sandboxed(WRITE, [file], o)).code).toBe(0);
  expect(read(file)).toBe("hi");
});

test("Writable file that became a link", async () => {
  const link = join(f.home, ".claude.json");
  const target = join(f.outside, "claude.json");
  writeFileSync(target, "{}");
  symlinkSync(target, link);
  for (const path of [link, target]) {
    const { code } = await sandboxed(WRITE, [path], { atHome: true, access: CLAUDE_JSON });
    expect({ path, refused: isRefusal(code), content: read(target) }).toEqual({
      path,
      refused: true,
      content: "{}",
    });
  }
});

/** Empty `folder` is opened; it can be neither removed, to be replaced by a link, nor renamed. */
async function expectPinned(folder: string, o: Parameters<typeof sandboxed>[2]) {
  const script = 'rmdir "$1"; rm -rf "$1"; ln -s "$2" "$1"';
  await sandboxed(script, [folder, f.outside], o);
  expect({ folder, kept: lstatSync(folder).isDirectory() }).toEqual({ folder, kept: true });
  await expectRenameRefused(folder, `${folder}.moved`, o);
}

test("an opened state folder cannot be replaced by a link", async () => {
  const state = join(f.home, ".claude");
  mkdirSync(state);
  const o = { atHome: true, access: stateAccess };
  await expectWritable(join(f.confinement.tmp, "control"));
  expect((await sandboxed('printf hi > "$1/x" && rm "$1/x"', [state], o)).code).toBe(0);
  await expectPinned(state, o);
});

/** Commits `.gitignore` files into the checkout; `files` maps their folders to their lines. */
function ignore(files: Readonly<Record<string, string>>) {
  for (const [folder, lines] of Object.entries(files)) {
    mkdirSync(join(f.checkout, folder), { recursive: true });
    writeFileSync(join(f.checkout, folder, ".gitignore"), lines);
  }
  gitSync(f.checkout, f.env, "add", "-A");
  gitSync(f.checkout, f.env, "commit", "-q", "-m", "ignore");
}

const status = () => gitSync(f.checkout, f.env, "status", "--porcelain");

/** The fixture's confinement with the build folders of its checkout opened. */
async function building(setting: readonly string[] = []): Promise<SessionConfinement> {
  const { folders } = await createBuildFolders().open(f.checkout, setting);
  return { ...f.confinement, writablePaths: folders };
}

test("Reviewer builds in the worktree", async () => {
  ignore({ ".": "target/\n" });
  const confinement = await building();
  expect(confinement.writablePaths).toEqual([join(f.checkout, "target")]);
  await expectWritable(join(f.checkout, "target/o"), confinement);
  await expectWriteRefused(join(f.checkout, "new.rs"), confinement);
  mkdirSync(join(f.checkout, "src"));
  await expectWriteRefused(join(f.checkout, "src/new.rs"), confinement);
  expect(status()).toBe("");
});

test("Build folder cannot be replaced by a link", async () => {
  // A nested folder, and a name with a space, a leading `-` and a non-ASCII letter.
  ignore({ ".": "target/\n-out é/\n", "apps/web": "/dist\n" });
  const confinement = await building();
  const names = ["-out é", "apps/web/dist", "target"];
  const folders = names.map((name) => join(f.checkout, name));
  expect(confinement.writablePaths.toSorted()).toEqual(folders);
  for (const folder of folders) {
    await expectWritable(join(folder, "o"), confinement);
    rmSync(join(folder, "o"));
    await expectPinned(folder, { confinement });
  }
  await expectWriteRefused(join(f.checkout, "apps/web/new.ts"), confinement);
  await expectRenameRefused(join(f.checkout, "apps"), join(f.temporary, "apps"), { confinement });
});

/** The folders of a reviewer: a build folder of the checkout and a cache outside the projects. */
async function buildFolderAndCache() {
  ignore({ ".": "target/\n" });
  const { writablePaths } = await building();
  const cache = join(f.home, ".cargo/registry");
  mkdirSync(cache, { recursive: true });
  const confinement = { ...f.confinement, writablePaths: [...writablePaths, cache] };
  return { target: join(f.checkout, "target"), cache, confinement };
}

test("opened folders are read, changed and run from", async () => {
  const { target, cache, confinement } = await buildFolderAndCache();
  const script = [
    'cd "$1"',
    "mkdir -p a/b",
    "printf '#!/bin/sh\\necho ran\\n' > a/tool",
    "chmod 755 a/tool",
    "mv a/tool a/b/tool",
    "cat a/b/tool",
    "ls a",
    "./a/b/tool",
    "rm -r a",
  ].join(" && ");
  for (const folder of [target, cache]) {
    const ran = await sandboxed(script, [folder], { atHome: true, confinement });
    expect({ folder, ...ran }).toEqual({
      folder,
      code: 0,
      stdout: "#!/bin/sh\necho ran\nb\nran\n",
    });
    expect(readdirSync(folder)).toEqual([]);
  }
});

// Only macOS grants these folders by rule; on Linux `nono` resolves them when it starts.
test.skipIf(process.platform !== "darwin")(
  "a folder that became a link before the sandbox started opens nothing",
  async () => {
    const { target, cache, confinement } = await buildFolderAndCache();
    const source = join(f.checkout, "src");
    mkdirSync(source);
    for (const folder of [target, cache]) {
      const file = join(source, "new.rs");
      const wrapped = await wrap(
        "/bin/sh",
        [
          "-c",
          `${WRITE}; printf hi > "$2"; printf hi > "$3"`,
          "sh",
          file,
          join(folder, "o"),
          join(f.scratch, "ran"),
        ],
        confinement,
      );
      // After the last look at the folder and before `nono` reads the profile.
      rmSync(folder, { recursive: true });
      symlinkSync(source, folder);
      Bun.spawnSync([wrapped.command, ...wrapped.args], {
        cwd: f.scratch,
        env: sandboxEnv(f.confinement.tmp),
        timeout: SPAWN_LIMIT_MS,
      });
      await wrapped.release();
      expect(read(join(f.scratch, "ran"))).toBe("hi");
      rmSync(join(f.scratch, "ran"));
      expect({ folder, written: readdirSync(source) }).toEqual({ folder, written: [] });
    }
  },
);

test("Installed programs stay locked", async () => {
  const registry = join(f.home, ".cargo/registry");
  const bin = join(f.home, ".cargo/bin");
  mkdirSync(registry, { recursive: true });
  mkdirSync(bin);
  const platform = process.platform === "darwin" ? "darwin" : "linux";
  const caches = await openableCaches(toolchainCaches(platform), f.home, f.confinement.lockedPaths);
  expect(caches.write).toEqual([registry]);
  const confinement = { ...f.confinement, writablePaths: caches.write };
  const o = { atHome: true, confinement };
  expect((await sandboxed(WRITE, [join(registry, "crate")], o)).code).toBe(0);
  expect(read(join(registry, "crate"))).toBe("hi");
  const { code } = await sandboxed(WRITE, [join(bin, "tool")], o);
  expect({ refused: isRefusal(code), made: existsSync(join(bin, "tool")) }).toEqual({
    refused: true,
    made: false,
  });
});

test("an opened cache folder cannot be replaced by a link", async () => {
  const registry = join(f.home, ".cargo/registry");
  mkdirSync(registry, { recursive: true });
  const platform = process.platform === "darwin" ? "darwin" : "linux";
  const caches = await openableCaches(toolchainCaches(platform), f.home, f.confinement.lockedPaths);
  const o = { atHome: true, confinement: { ...f.confinement, writablePaths: caches.write } };
  expect((await sandboxed('printf hi > "$1/x" && rm "$1/x"', [registry], o)).code).toBe(0);
  await expectPinned(registry, o);
});

test("Inherited sandbox variable", async () => {
  const target = join(f.checkout, "smoke.txt");
  const env = { ...sandboxEnv(f.confinement.tmp), NONO_ALLOW: f.checkout };
  const args = ["-c", WRITE, "sh", target];
  // Passed on, the variable would open the checkout.
  const wrapped = await wrap("/bin/sh", args, f.confinement);
  Bun.spawnSync([wrapped.command, ...wrapped.args], {
    cwd: f.scratch,
    env,
    timeout: SPAWN_LIMIT_MS,
  });
  await wrapped.release();
  expect(existsSync(target)).toBe(true);
  rmSync(target);
  const agent = await spawnConfined(
    { sandbox, spawner: bunSpawner, logger: silent },
    {
      own: { command: "/bin/sh", args },
      cwd: f.scratch,
      env,
      confinement: f.confinement,
      access: NO_ACCESS,
      ended: () => false,
      spawned: (proc) => stops.push(() => proc.kill()),
    },
  );
  expect(isRefusal((await agent?.exited) ?? null)).toBe(true);
  expect(existsSync(target)).toBe(false);
});

/** Names, modes and contents below `folder`, links not followed. */
function snapshot(folder: string): readonly string[] {
  const entries = readdirSync(folder, { recursive: true, encoding: "utf8" }).toSorted();
  return [".", ...entries].map((name) => {
    const path = join(folder, name);
    const found = lstatSync(path);
    return `${name} ${found.mode.toString(8)} ${found.isFile() ? read(path) : ""}`;
  });
}

/** Every tracked file of the checkout with its mode and content, and what git sees changed. */
function trackedState() {
  const files = gitSync(f.checkout, f.env, "ls-files", "-z")
    .split("\0")
    .filter((name) => name !== "");
  return {
    status: status(),
    files: files.map((name) => {
      const path = join(f.checkout, name);
      return `${name} ${lstatSync(path).mode.toString(8)} ${read(path)}`;
    }),
  };
}

const REOPENINGS = 200;

/** What `support/outliving-writer.ts` reports. */
type WriterReport = {
  readonly rounds: number;
  readonly links: Readonly<Record<string, number>>;
  readonly awaitedMade: number;
};

test.skipIf(process.platform !== "darwin")(
  "Outliving process swaps folders during a resume",
  async () => {
    ignore({ ".": "target/\n" });
    // Below the opened `target`, so the writer can swap the folders the daemon has to create.
    const setting = ["target/sub/deep"];
    // Modes the daemon never sets, so a mode change that followed a link shows.
    chmodSync(f.outside, 0o755);
    writeFileSync(join(f.outside, "file"), "outside\n", { mode: 0o644 });
    const untouched = { outside: snapshot(f.outside), tracked: trackedState() };
    const observed = () => ({ outside: snapshot(f.outside), tracked: trackedState() });

    const buildFolders = createBuildFolders();
    const scratch = createSessionScratch({
      roots: async () => [f.projects],
      dataDir: f.data,
      openFolders: async ({ cwd }) => {
        const { folders } = await buildFolders.open(cwd, setting);
        return { paths: folders, files: [], warnings: [] };
      },
      logger: silent,
    });
    const owner: ScratchOwner = {
      id: idOf("session", "outliving"),
      role: "reviewer",
      cwd: f.checkout,
      projectId: idOf("project", "p"),
    };
    const prepared = await scratch.prepare(owner);
    if (!prepared.ok) throw new Error(prepared.error.message);
    const { confinement } = prepared.value;
    const target = join(f.checkout, "target");
    expect(confinement.writablePaths).toEqual([target]);

    const script = join(f.data, "outliving-writer.ts");
    copyFileSync(join(import.meta.dir, "support/outliving-writer.ts"), script);
    const report = join(f.temporary, "report");
    const keepRunning = join(f.data, "keep-running");
    writeFileSync(keepRunning, "");
    stops.push(async () => rmSync(keepRunning, { force: true }));
    const sub = join(target, "sub");
    const deep = join(sub, "deep");
    await startOutliving(
      [script],
      {
        FOLDERS: JSON.stringify([confinement.scratch, confinement.tmp, target, sub]),
        NAMES: JSON.stringify(["tmp", "sub", "deep"]),
        OUTSIDE: f.outside,
        REPORT: report,
        KEEP_RUNNING: keepRunning,
        SPARED: sub,
        AWAITED: deep,
      },
      confinement,
    );
    const swapped = [confinement.tmp, sub, deep];
    const reported = (): WriterReport =>
      existsSync(report) ? JSON.parse(read(report)) : { rounds: 0, links: {}, awaitedMade: 0 };
    const links = (): number[] => {
      const counted = reported().links;
      return swapped.map((path) => counted[path] ?? 0);
    };
    /** How often the daemon has made `deep`, once the writer has seen what is there now. */
    const timesDeepWasMade = async (): Promise<number> => {
      const { rounds } = reported();
      // The second round that ends from now on also started after now.
      await until(() => reported().rounds >= rounds + 2);
      return reported().awaitedMade;
    };
    await until(() => links().every((count) => count > 0));

    const before = links();
    // Refused calls change nothing either, so some have to get through for the check to mean much.
    const reached = { reopened: 0, createdDeep: 0 };
    for (let i = 0; i < REOPENINGS; i += 1) {
      if ((await scratch.reopen(owner)).ok) reached.reopened += 1;
      const madeBefore = await timesDeepWasMade();
      const { folders } = await buildFolders.open(f.checkout, setting);
      const wasMade = (await timesDeepWasMade()) > madeBefore;
      if (folders.includes(target) && wasMade) reached.createdDeep += 1;
    }
    expect(reached.reopened).toBeGreaterThan(0);
    expect(reached.createdDeep).toBeGreaterThan(0);
    // The writer kept swapping all the while.
    expect(links().every((count, i) => count > (before[i] ?? 0) + REOPENINGS / 10)).toBe(true);
    expect(observed()).toEqual(untouched);

    const atRemoval = links();
    await scratch.remove(owner.id);
    // `target` outlives the session's scratch folder, and the writer goes on in it.
    await until(() => (links()[1] ?? 0) > (atRemoval[1] ?? 0));
    expect(existsSync(confinement.scratch)).toBe(false);
    expect(observed()).toEqual(untouched);
  },
  // timeout: 200 reopenings, each running git several times, while the writer takes a core.
  600_000,
);

// A compiler keeps its linker in folders of its own (`/usr/libexec` on Debian). The command lies
// outside `/usr`, as an agent does, so its installation folder does not open them by chance.
test.skipIf(Bun.which("cc") === null)(
  "an agent installed elsewhere compiles and links",
  async () => {
    const tool = join(f.outside, "compile");
    writeFileSync(
      tool,
      [
        "#!/bin/sh",
        'cd "$TMPDIR" &&',
        "printf '#include <stdio.h>\\nint main(void) { return 0; }\\n' > a.c &&",
        "cc a.c -o a && ./a",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    const wrapped = await wrap(tool, [], f.confinement, { sandbox: sandboxAtHome() });
    const proc = Bun.spawnSync([wrapped.command, ...wrapped.args], {
      cwd: f.scratch,
      env: { ...sandboxEnv(f.confinement.tmp), PATH: "/usr/bin:/bin", HOME: f.home },
      stdout: "pipe",
      stderr: "pipe",
      timeout: SPAWN_LIMIT_MS,
    });
    await wrapped.release();
    expect({ code: proc.exitCode, stderr: proc.stderr.toString() }).toEqual({
      code: 0,
      stderr: "",
    });
  },
);
