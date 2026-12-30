import { afterEach, describe, expect, test } from "bun:test";
import { appendFile, copyFile, mkdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import {
  cleanupTemp,
  gitSync,
  makeTemp,
  withoutGitEnv,
} from "../../packages/repo-git/tests/support/temp";
import { ROOT } from "./helpers";

const STUBS = resolve(ROOT, "tests/repo/fixtures/lint-stubs");

const TS_FILE = "packages/a/src/a.ts";
const RUST_FILE = "crates/pi-acp/src/main.rs";
const GO_FILE = "crates/pi-acp/pig-bridge/main.go";
const EMBEDDED_FILE = "packages/telemetry/tests/scrub.vectors.json";

const PROJECT_FILES = [
  "README.md",
  TS_FILE,
  RUST_FILE,
  GO_FILE,
  EMBEDDED_FILE,
  "scripts/design/a.ts",
  "crates/pi-acp/extension/a.ts",
  "apps/web/src/a.ts",
  "apps/web/package.json",
  "apps/web/node_modules/$app/tsconfig.json",
  "apps/web/.svelte-kit/types/route_meta_data.json",
];

const BUN_LINT = /^bun lint --no-script --type-aware --deny-warnings$/;
const BUN_FMT = /^bun fmt --no-script --check$/;
const EXCEPTION_CHECK = /^bun scripts\/lint\/check-exceptions\.ts$/;
const CARGO = /^cargo /;
const CARGO_COMMANDS = [/^cargo fmt /, /^cargo clippy .*--all-targets/, /^cargo clippy .*-F /];
const GOFMT = /^gofmt -l \.$/;
const GO_VET = /^go vet \.\/\.\.\.$/;

async function write(dir: string, path: string, text: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), text);
}

/** A git repository with the real `Taskfile.yml` and one file of each kind, in which no task has run. */
async function project(): Promise<string> {
  const dir = join(makeTemp("lint-skip-"), "project");
  for (const path of PROJECT_FILES) await write(dir, path, "first\n");
  for (const path of ["Taskfile.yml", ".gitignore"]) {
    await copyFile(resolve(ROOT, path), join(dir, path));
  }
  await mkdir(join(dir, "node_modules/.bin"), { recursive: true });
  await symlink(
    resolve(ROOT, "tests/repo/fixtures/task-stubs/e2e"),
    join(dir, "node_modules/.bin/e2e"),
  );
  gitSync(dir, {}, "init", "--quiet");
  return dir;
}

/** Runs `task <task>` in `dir` with stub commands; `logged` holds the commands of this run only. */
async function lint(dir: string, task: string, env: Record<string, string> = {}) {
  const log = join(dir, "../commands.log");
  await rm(log, { force: true });
  const proc = Bun.spawn(["task", task], {
    cwd: dir,
    env: withoutGitEnv({
      ...process.env,
      PATH: `${STUBS}:${process.env.PATH}`,
      PWD: dir,
      STUB_LOG: log,
      STUB_FAIL: "",
      STUB_KILL: "",
      ...env,
    }),
    stdout: "ignore",
    stderr: "pipe",
  });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  const file = Bun.file(log);
  const logged = (await file.exists()) ? (await file.text()).split("\n").filter(Boolean) : [];
  return { code, stderr, logged };
}

async function passed(dir: string, task: string) {
  const run = await lint(dir, task);
  expect({ code: run.code, stderr: run.stderr }).toMatchObject({ code: 0 });
  return run;
}

async function passedProject(): Promise<string> {
  const dir = await project();
  await passed(dir, "lint");
  return dir;
}

const ran = (logged: string[], command: RegExp): boolean =>
  logged.some((line) => command.test(line));

const loggedAs = (command: string): RegExp => new RegExp(`^${command.replaceAll(".", "\\.")}`);

afterEach(cleanupTemp);

describe("task lint after a passed run", () => {
  test("a documentation change runs no language lint", async () => {
    const dir = await passedProject();
    await appendFile(join(dir, "README.md"), "more\n");
    await write(dir, "target/x.json", "{}\n");

    const { logged } = await passed(dir, "lint");

    for (const command of [BUN_LINT, CARGO, GO_VET]) {
      expect({ command, ran: ran(logged, command) }).toEqual({ command, ran: false });
    }
    for (const command of [BUN_FMT, EXCEPTION_CHECK]) {
      expect({ command, ran: ran(logged, command) }).toEqual({ command, ran: true });
    }
  }, 30_000); // timeout: runs task lint several times

  const LANGUAGES = [
    { language: "TypeScript", file: TS_FILE, runs: [BUN_LINT], skips: [CARGO, GO_VET] },
    { language: "Rust", file: RUST_FILE, runs: CARGO_COMMANDS, skips: [BUN_LINT, GO_VET] },
    { language: "Go", file: GO_FILE, runs: [GOFMT, GO_VET], skips: [BUN_LINT] },
  ];
  const beside = (file: string, name: string) => join(dirname(file), name + extname(file));
  const CHANGES = [
    {
      change: "changed",
      apply: (dir: string, file: string) => appendFile(join(dir, file), "more\n"),
    },
    {
      change: "added",
      apply: (dir: string, file: string) => write(dir, beside(file, "added"), "new\n"),
    },
    { change: "deleted", apply: (dir: string, file: string) => rm(join(dir, file)) },
    {
      change: "renamed",
      apply: (dir: string, file: string) =>
        rename(join(dir, file), join(dir, beside(file, "renamed"))),
    },
  ];

  test.each(LANGUAGES.flatMap((row) => CHANGES.map((change) => ({ ...row, ...change }))))(
    "a change runs the lint of its language: $language file $change",
    async ({ file, runs, skips, apply }) => {
      const dir = await passedProject();
      await apply(dir, file);

      const { logged } = await passed(dir, "lint");

      for (const command of runs) {
        expect({ command, ran: ran(logged, command) }).toEqual({ command, ran: true });
      }
      for (const command of skips) {
        expect({ command, ran: ran(logged, command) }).toEqual({ command, ran: false });
      }
    },
    30_000, // timeout: runs task lint several times
  );

  test("an embedded file runs the Rust lint", async () => {
    const dir = await passedProject();
    await appendFile(join(dir, EMBEDDED_FILE), "more\n");

    const { logged } = await passed(dir, "lint");

    for (const command of CARGO_COMMANDS) {
      expect({ command, ran: ran(logged, command) }).toEqual({ command, ran: true });
    }
  }, 30_000); // timeout: runs task lint several times
});

const LEAVES = [
  { task: "lint:ts", command: "bun lint", input: TS_FILE },
  { task: "lint:rust", command: "cargo fmt", input: RUST_FILE },
  { task: "lint:go", command: "go vet", input: GO_FILE },
  { task: "lint:types:root", command: "bun check --no-script -p .", input: TS_FILE },
  {
    task: "lint:types:design",
    command: "bun check --no-script -p scripts/design",
    input: "scripts/design/a.ts",
  },
  {
    task: "lint:types:pi-acp",
    command: "bun check --no-script -p crates/pi-acp",
    input: "crates/pi-acp/extension/a.ts",
  },
  { task: "lint:types:web", command: "bun run", input: "apps/web/src/a.ts" },
];

describe("a single lint task", () => {
  test.each(LEAVES)(
    "an unchanged leaf is skipped: $task",
    async ({ task, command }) => {
      const dir = await project();
      expect(ran((await passed(dir, task)).logged, loggedAs(command))).toBe(true);

      expect(ran((await passed(dir, task)).logged, loggedAs(command))).toBe(false);
    },
    30_000, // timeout: runs a task twice
  );

  test.each(LEAVES)(
    "a failed lint runs again: $task",
    async ({ task, command }) => {
      const dir = await project();
      for (const attempt of [1, 2]) {
        const failed = await lint(dir, task, { STUB_FAIL: command });
        expect({ attempt, ran: ran(failed.logged, loggedAs(command)) }).toEqual({
          attempt,
          ran: true,
        });
        expect(failed.code).not.toBe(0);
      }

      expect(ran((await passed(dir, task)).logged, loggedAs(command))).toBe(true);
    },
    30_000, // timeout: runs a task three times
  );

  test.each(LEAVES)(
    "a killed lint runs again: $task",
    async ({ task, command, input }) => {
      const dir = await project();
      await passed(dir, task);
      await appendFile(join(dir, input), "more\n");
      const killed = await lint(dir, task, { STUB_KILL: command });
      expect(ran(killed.logged, loggedAs(command))).toBe(true);
      expect(killed.code).not.toBe(0);

      expect(ran((await passed(dir, task)).logged, loggedAs(command))).toBe(true);
    },
    30_000, // timeout: runs a task three times
  );

  test("a failed lint of the umbrella runs again", async () => {
    const dir = await project();
    const failed = await lint(dir, "lint", { STUB_FAIL: "cargo fmt" });
    expect(failed.code).not.toBe(0);

    const { logged } = await passed(dir, "lint");
    for (const command of CARGO_COMMANDS) {
      expect({ command, ran: ran(logged, command) }).toEqual({ command, ran: true });
    }

    expect(ran((await passed(dir, "lint")).logged, CARGO)).toBe(false);
  }, 30_000); // timeout: runs task lint three times
});
