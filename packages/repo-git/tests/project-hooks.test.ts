import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { noopLogger } from "@livespec/contracts/fakes";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GitCli } from "../src/index.ts";
import { configHooksSkipReason } from "./support/config-hooks.ts";
import { type GitServer, startGitServer } from "./support/http-git-server.ts";
import {
  cleanupTemp,
  gitSync,
  isolatedGitEnv,
  makeTemp,
  seedBareRemote,
  withoutGitEnv,
} from "./support/temp.ts";

afterEach(cleanupTemp);

/** A clone, and a home whose `.gitconfig` the application's git commands read. */
function setUp() {
  const root = makeTemp();
  const home = join(root, "home");
  mkdirSync(home);
  const setupEnv = isolatedGitEnv(home);
  const { GIT_CONFIG_GLOBAL: _ignoresHome, ...env } = setupEnv;
  const remote = seedBareRemote(root, setupEnv);
  const clone = join(root, "clone");
  gitSync(root, setupEnv, "clone", "-q", "--template=", remote, clone);
  return {
    root,
    home,
    setupEnv,
    remote,
    clone,
    git: new GitCli({ logger: noopLogger, env }),
    mark: join(root, "ran"),
    plantedMark: join(root, "planted-ran"),
  };
}

type Setup = ReturnType<typeof setUp>;

function writeHook(folder: string, name: string, body: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), `#!/bin/sh\n${body}\n`);
  chmodSync(join(folder, name), 0o755);
}

/** Hooks in `folder` that add their name to the file `mark`. */
function writeMarkingHooks(folder: string, mark: string, names: readonly string[]): void {
  for (const name of names) writeHook(folder, name, `echo ${name} >> '${mark}'`);
}

/** Names of the hooks that ran since the last call. */
function takeRan(mark: string): string[] {
  if (!existsSync(mark)) return [];
  const names = readFileSync(mark, "utf8").trim().split("\n");
  rmSync(mark);
  return [...new Set(names)].toSorted();
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: { message: string } }): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const HOOKS = ["pre-commit", "commit-msg", "pre-merge-commit", "post-checkout", "post-merge"];

function plantUserHooks(s: Setup): void {
  const folder = join(s.home, "hooks");
  writeMarkingHooks(folder, s.plantedMark, HOOKS);
  writeFileSync(join(s.home, ".gitconfig"), `[core]\n\thooksPath = ${folder}\n`);
}

const addWorktree = (s: Setup, name: string) =>
  s.git.addWorktree(s.clone, { path: join(s.root, name), branch: name, from: "main" });

/** Every command that may run hooks, each with the hooks it must run. */
async function expectProjectHooks(s: Setup): Promise<void> {
  const worktree = must(await addWorktree(s, "change")).path;
  expect(takeRan(s.mark)).toEqual(["post-checkout"]);
  writeFileSync(join(worktree, "a.txt"), "a\n");
  must(await s.git.commitAll(worktree, { message: "a" }));
  expect(takeRan(s.mark)).toEqual(["commit-msg", "pre-commit"]);
  const target = must(await addWorktree(s, "target")).path;
  takeRan(s.mark);
  must(await s.git.merge(target, "change", { message: "merge change" }));
  expect(takeRan(s.mark)).toEqual(["commit-msg", "post-merge", "pre-merge-commit"]);
  must(await s.git.fastForward(s.clone, "change"));
  expect(takeRan(s.mark)).toEqual(["post-merge"]);
}

const installPlainHooks = (s: Setup) =>
  writeMarkingHooks(join(s.clone, ".git/hooks"), s.mark, HOOKS);

function installLefthookHooks(s: Setup): void {
  const commands = HOOKS.map(
    (name) => `${name}:\n  commands:\n    mark:\n      run: echo ${name} >> '${s.mark}'\n`,
  );
  writeFileSync(join(s.clone, "lefthook.yml"), commands.join("\n"));
  gitSync(s.clone, s.setupEnv, "add", "lefthook.yml");
  gitSync(s.clone, s.setupEnv, "commit", "-q", "-m", "add lefthook");
  const installed = Bun.spawnSync(["lefthook", "install"], {
    cwd: s.clone,
    env: { ...withoutGitEnv(process.env), ...s.setupEnv },
  });
  if (installed.exitCode !== 0) throw new Error(installed.stderr.toString());
}

const hasLefthook = Bun.which("lefthook") !== null;
const lefthookTitle = hasLefthook ? "" : " (skipped: lefthook is not on PATH)";

describe("Hooks of the project only", () => {
  test("plain hooks of the clone run", async () => {
    const s = setUp();
    installPlainHooks(s);
    await expectProjectHooks(s);
  });

  test.skipIf(!hasLefthook)(`Lefthook hooks run${lefthookTitle}`, async () => {
    const s = setUp();
    installLefthookHooks(s);
    await expectProjectHooks(s);
  });

  test("Failing project hook stops the commit", async () => {
    const s = setUp();
    writeHook(join(s.clone, ".git/hooks"), "pre-commit", "exit 1");
    const before = gitSync(s.clone, s.setupEnv, "rev-parse", "HEAD");
    writeFileSync(join(s.clone, "a.txt"), "a\n");
    expect((await s.git.commitAll(s.clone, { message: "a" })).ok).toBe(false);
    expect(gitSync(s.clone, s.setupEnv, "rev-parse", "HEAD")).toBe(before);
  });

  test("Hook of the user configuration does not run", async () => {
    const s = setUp();
    installPlainHooks(s);
    plantUserHooks(s);
    await expectProjectHooks(s);
    expect(takeRan(s.plantedMark)).toEqual([]);
  });

  test.skipIf(!hasLefthook)(
    `lefthook hooks run beside planted user hooks${lefthookTitle}`,
    async () => {
      const s = setUp();
      installLefthookHooks(s);
      plantUserHooks(s);
      await expectProjectHooks(s);
      expect(takeRan(s.plantedMark)).toEqual([]);
    },
  );

  test("a clone without hooks runs no user hook", async () => {
    const s = setUp();
    plantUserHooks(s);
    const worktree = must(await addWorktree(s, "change")).path;
    writeFileSync(join(worktree, "a.txt"), "a\n");
    must(await s.git.commitAll(worktree, { message: "a" }));
    must(await s.git.fastForward(s.clone, "change"));
    expect(takeRan(s.plantedMark)).toEqual([]);
  });

  test("Template hooks do not reach a clone", async () => {
    const s = setUp();
    const template = join(s.home, "template");
    writeMarkingHooks(join(template, "hooks"), s.plantedMark, ["pre-commit", "post-checkout"]);
    writeFileSync(join(s.home, ".gitconfig"), `[init]\n\ttemplateDir = ${template}\n`);
    const fresh = join(s.root, "fresh");
    must(await s.git.clone(s.remote, fresh));
    expect(existsSync(join(fresh, ".git/hooks/pre-commit"))).toBe(false);
    expect(takeRan(s.plantedMark)).toEqual([]);
  });
});

describe("core.hooksPath of the clone", () => {
  test("an absolute folder replaces .git/hooks", async () => {
    const s = setUp();
    plantUserHooks(s);
    writeHook(join(s.clone, ".git/hooks"), "pre-commit", "exit 1");
    const folder = join(s.root, "project hooks é");
    writeMarkingHooks(folder, s.mark, HOOKS);
    must(await s.git.setConfig(s.clone, "core.hooksPath", folder));
    await expectProjectHooks(s);
    expect(takeRan(s.plantedMark)).toEqual([]);
  });

  test("a relative folder is the one of the checkout the command runs in", async () => {
    const s = setUp();
    plantUserHooks(s);
    writeMarkingHooks(join(s.clone, "tools/hooks"), s.mark, HOOKS);
    gitSync(s.clone, s.setupEnv, "add", "-A");
    gitSync(s.clone, s.setupEnv, "commit", "-q", "-m", "add hooks");
    must(await s.git.setConfig(s.clone, "core.hooksPath", "tools/hooks"));
    await expectProjectHooks(s);
    expect(takeRan(s.plantedMark)).toEqual([]);
  });

  test("a relative folder of a new worktree is its own, not the one of the clone", async () => {
    const s = setUp();
    const folder = join(s.clone, "tools/hooks");
    writeHook(folder, "post-checkout", `echo branch >> '${s.mark}'`);
    gitSync(s.clone, s.setupEnv, "add", "-A");
    gitSync(s.clone, s.setupEnv, "commit", "-q", "-m", "add hooks");
    writeHook(folder, "post-checkout", `echo clone >> '${s.mark}'`);
    must(await s.git.setConfig(s.clone, "core.hooksPath", "tools/hooks"));
    must(await addWorktree(s, "change"));
    expect(takeRan(s.mark)).toEqual(["branch"]);
  });

  test("a folder below the home is found", async () => {
    const s = setUp();
    writeMarkingHooks(join(s.home, "project-hooks"), s.mark, HOOKS);
    must(await s.git.setConfig(s.clone, "core.hooksPath", "~/project-hooks"));
    await expectProjectHooks(s);
  });

  test("an empty value runs no hook, also none at the top of the checkout", async () => {
    const s = setUp();
    plantUserHooks(s);
    installPlainHooks(s);
    writeMarkingHooks(s.clone, s.mark, HOOKS);
    must(await s.git.setConfig(s.clone, "core.hooksPath", ""));
    must(await s.git.commitAll(s.clone, { message: "a" }));
    expect(takeRan(s.mark)).toEqual([]);
    expect(takeRan(s.plantedMark)).toEqual([]);
  });
});

const configSkip = configHooksSkipReason();
const configTitle = configSkip === null ? "" : ` (skipped: ${configSkip})`;

const CONFIG_EVENTS = [...HOOKS, "reference-transaction", "post-index-change"];

/** A `[hook]` section for every event of `CONFIG_EVENTS` whose program adds a line to `mark`. */
function hookSection(mark: string): string {
  const events = CONFIG_EVENTS.map((event) => `\tevent = ${event}\n`).join("");
  return `[hook "planted"]\n${events}\tcommand = "echo planted >> '${mark}'; :"\n`;
}

const defineInHome = (s: Setup) =>
  writeFileSync(join(s.home, ".gitconfig"), hookSection(s.plantedMark));

function includeFromHome(s: Setup): void {
  const included = join(s.home, "included");
  writeFileSync(included, hookSection(s.plantedMark));
  writeFileSync(join(s.home, ".gitconfig"), `[includeIf "gitdir:/**"]\n\tpath = ${included}\n`);
}

describe.skipIf(configSkip !== null)(`hooks defined in configuration files${configTitle}`, () => {
  const auth = { username: "alice", token: "s3cret-token-value" };
  let serverRoot: string;
  let server: GitServer;

  beforeAll(async () => {
    serverRoot = mkdtempSync(join(tmpdir(), "repo-git-srv-"));
    server = await startGitServer({ root: serverRoot, ...auth });
    await server.seed("acme/app", { "README.md": "# app\n" });
  });

  afterAll(async () => {
    await server.stop();
    rmSync(serverRoot, { recursive: true, force: true });
  });

  test.each([
    ["~/.gitconfig", defineInHome],
    ["a file ~/.gitconfig includes conditionally", includeFromHome],
  ])("Hook defined in a configuration file does not run: %s", async (_where, define) => {
    const s = setUp();
    installPlainHooks(s);
    define(s);
    await expectProjectHooks(s);
    must(await s.git.fetch(s.clone));
    const fresh = join(s.root, "fresh");
    must(await s.git.clone(server.url("acme/app"), fresh, auth));
    await server.addCommit("acme/app", "main", { "new.txt": s.root });
    must(await s.git.fetch(fresh, auth));
    expect(takeRan(s.plantedMark)).toEqual([]);
  });

  test("a definition in the clone's own configuration does not run", async () => {
    const s = setUp();
    const fresh = join(s.root, "fresh");
    must(await s.git.clone(server.url("acme/app"), fresh, auth));
    appendFileSync(join(fresh, ".git/config"), hookSection(s.plantedMark));
    await server.addCommit("acme/app", "main", { "new.txt": s.root });
    must(await s.git.fetch(fresh, auth));
    writeFileSync(join(fresh, "a.txt"), "a\n");
    must(await s.git.commitAll(fresh, { message: "a" }));
    must(await s.git.addWorktree(fresh, { path: join(s.root, "w"), branch: "w", from: "main" }));
    expect(takeRan(s.plantedMark)).toEqual([]);
  });
});
