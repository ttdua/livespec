import { Glob } from "bun";
import { expect, test } from "bun:test";
import { dirname, join, resolve } from "node:path";
import { isRecord } from "@livespec/contracts";
import { withoutGitEnv } from "../../packages/repo-git/tests/support/temp";
import { ROOT, readJson, packageJson, repoFiles } from "./helpers";

type Command = string | { cmd?: string; task?: string; if?: string; vars?: object };
type Task = {
  desc?: string;
  failfast?: boolean;
  internal?: boolean;
  run?: string;
  status?: string[];
  cmds?: Command[];
  deps?: unknown[];
  platforms?: string[];
  preconditions?: unknown[];
  sources?: unknown[];
  generates?: string[];
  dir?: string;
  use_gitignore?: boolean;
  vars?: Record<string, unknown>;
};
type Taskfile = { version: string; set?: string[]; tasks: Record<string, Task> };

const isTaskfile = (value: unknown): value is Taskfile =>
  isRecord(value) && typeof value.version === "string" && isRecord(value.tasks);

const parsed: unknown = Bun.YAML.parse(await Bun.file(resolve(ROOT, "Taskfile.yml")).text());
if (!isTaskfile(parsed)) {
  throw new Error("Taskfile.yml: expected `version` and `tasks`");
}
const taskfile: Taskfile = parsed;
const tasks = taskfile.tasks;

const taskOf = (name: string): Task => {
  const task = tasks[name];
  if (!task) {
    throw new Error(`Taskfile.yml: missing task ${name}`);
  }
  return task;
};
const cmdText = (task: Task): string =>
  (task.cmds ?? []).map((c) => (typeof c === "string" ? c : (c.cmd ?? ""))).join("\n");
const depNames = (task: Task): string[] =>
  (task.deps ?? []).map((d) => (typeof d === "string" ? d : isRecord(d) ? String(d.task) : ""));

/** Whether `pattern` names the dot of each hidden segment of `path`; go-task's wildcards skip those. */
const namesHidden = (pattern: string, path: string): boolean => {
  const dotted = pattern
    .replaceAll("{.,}", ".")
    .split("/")
    .filter((part) => part.startsWith("."));
  return path
    .split("/")
    .every((part) => !part.startsWith(".") || dotted.some((name) => new Glob(name).match(part)));
};

/** Whether `path`, relative to the repository root, is in the `sources` of task `name`. */
function covers(name: string, path: string): boolean {
  const { sources = [], dir = "." } = taskOf(name);
  const matches = (pattern: string): boolean => {
    const fromRoot = pattern.startsWith("{{.ROOT_DIR}}/")
      ? pattern.slice("{{.ROOT_DIR}}/".length)
      : join(dir, pattern);
    return new Glob(fromRoot).match(path);
  };
  return (
    sources.some(
      (source) => typeof source === "string" && matches(source) && namesHidden(source, path),
    ) && !sources.some((source) => isRecord(source) && matches(String(source.exclude)))
  );
}

/** Asserts that task `name` has the skippable-check shape and returns the commands it guards. */
function checkCommands(name: string): string[] {
  const task = taskOf(name);
  const commands = cmdText(task).split("\n");
  const marker = '"{{.PASSED}}/{{.TASK}}"';
  expect({ name, generates: task.generates, first: commands[0], last: commands.at(-1) }).toEqual({
    name,
    generates: ["{{.PASSED}}/{{.TASK}}"],
    first: `rm -f ${marker}`,
    last: `mkdir -p "{{.PASSED}}" && touch ${marker}`,
  });
  return commands.slice(1, -1);
}

const CONTRACT = [
  "fmt",
  "lint",
  "test",
  "test:os",
  "e2e",
  "build",
  "check",
  "setup",
  "default",
  "fmt:ts",
  "fmt:rust",
  "fmt:go",
  "lint:types",
  "lint:ts",
  "lint:format",
  "lint:rust",
  "lint:go",
  "lint:exceptions",
  "test:unit",
  "test:rust",
  "test:go",
  "test:macos",
  "e2e:journeys:replay",
  "e2e:journeys:record",
  "e2e:technical:replay",
  "e2e:technical:record",
  "test:smoke",
  "build:web",
  "build:pi-acp",
  "dev:web",
  "ci:macos-paths",
  "e2e:run-dir",
  "e2e:run",
  "deps:node",
];

async function runTask(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn(["task", ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, code };
}

test("Taskfile declares the grouped tasks", () => {
  expect(taskfile.version).toBe("3");
  for (const name of CONTRACT) {
    expect({ name, present: name in tasks }).toEqual({ name, present: true });
  }
});

test("every task has a desc or is internal", () => {
  for (const [name, task] of Object.entries(tasks)) {
    expect({ name, ok: Boolean(task.desc) || task.internal === true }).toEqual({ name, ok: true });
  }
});

test("commands run under a strict shell", () => {
  expect(taskfile.set).toEqual(["errexit", "nounset", "pipefail"]);
});

test("check runs lint, test and build:web in order", () => {
  const check = taskOf("check");
  expect(check.cmds).toEqual([{ task: "lint" }, { task: "test" }, { task: "build:web" }]);
  expect(check.deps).toBeUndefined();
});

test("test:unit builds the web app once and runs in parallel", () => {
  const unit = taskOf("test:unit");
  expect(depNames(unit)).toEqual(["deps:node", "build:web"]);
  const cmds = JSON.stringify(unit.cmds);
  expect(cmds).toContain("bun test --parallel={{.TEST_WORKERS}}");
  expect(cmds).not.toMatch(/--parallel(?!=)/);
  // Room for a busy machine; tests that need another limit set their own.
  expect(cmds).toContain("--timeout=30000");
  expect(cmds).toContain("--timings .task/bun-test-timings.json --update-timings");
});

test("test workers default to half the cores and can be overridden", async () => {
  const vars = JSON.stringify(taskOf("test:unit").vars);
  expect(vars).toContain("LIVESPEC_TEST_WORKERS");
  expect(vars).toContain("_NPROCESSORS_ONLN");
  const dry = ["--dry", "--verbose", "test:unit"];
  const override = await runTask(dry, { LIVESPEC_TEST_WORKERS: "3" });
  expect(override.code).toBe(0);
  expect(override.stdout + override.stderr).toContain("bun test --parallel=3 ");
  const invalid = await runTask(dry, { LIVESPEC_TEST_WORKERS: "abc" });
  expect(invalid.stdout + invalid.stderr).toContain("bun test --parallel=1 ");
  const cores = Number((await Bun.$`getconf _NPROCESSORS_ONLN`.text()).trim());
  // An empty value falls back to the default, like an unset one (`${VAR:-default}`).
  const byDefault = await runTask(dry, { LIVESPEC_TEST_WORKERS: "" });
  expect(byDefault.stdout + byDefault.stderr).toContain(
    `bun test --parallel=${Math.max(1, Math.floor(cores / 2))} `,
  );
});

test("a failing leaf fails its umbrella and is named", async () => {
  const dir = resolve(ROOT, "tests/repo/fixtures/taskfile");
  const { stdout, stderr, code } = await runTask(["--dir", dir, "lint"]);
  expect(code).not.toBe(0);
  expect(stdout + stderr).toContain("leaf-broken");
  expect(stdout + stderr).toContain("task: Failed to run task");
});

test("parallel umbrellas stop on the first failing leaf", () => {
  for (const name of ["fmt", "lint", "test", "build"]) {
    expect({ name, failfast: taskOf(name).failfast }).toEqual({ name, failfast: true });
  }
});

test("umbrellas fan out to their leaves", () => {
  expect(depNames(taskOf("fmt"))).toEqual(["fmt:ts", "fmt:rust", "fmt:go"]);
  expect(depNames(taskOf("lint"))).toEqual([
    "lint:types",
    "lint:ts",
    "lint:format",
    "lint:rust",
    "lint:go",
    "lint:exceptions",
  ]);
  expect(depNames(taskOf("test"))).toEqual(["test:unit", "test:rust", "test:go"]);
  expect(taskOf("e2e").cmds).toEqual([
    { task: "e2e:technical:replay" },
    { task: "e2e:journeys:replay" },
  ]);
  expect(depNames(taskOf("build"))).toEqual(["build:web", "build:pi-acp"]);
});

test("the technical tasks build the web app, then run their own target; only replay is strict", () => {
  for (const [name, strict] of [
    ["e2e:technical:replay", "1"],
    ["e2e:technical:record", ""],
  ] as const) {
    const task = taskOf(name);
    expect({ name, deps: depNames(task) }).toEqual({ name, deps: ["deps:node", "build:web"] });
    expect({ name, cmds: task.cmds }).toEqual({
      name,
      cmds: [
        {
          task: "e2e:run",
          vars: { GROUP: "technical", STRICT: strict, ARGS: "{{.CLI_ARGS}}" },
        },
      ],
    });
  }
});

test("warnings fail lint and web typecheck", async () => {
  const web = await readJson("apps/web/package.json", packageJson);
  expect(cmdText(taskOf("lint:ts"))).toContain("--deny-warnings");
  expect(web.scripts?.typecheck).toContain("--fail-on-warnings");
});

test("lint and format run on Bun's own tools", () => {
  expect(checkCommands("lint:ts")).toEqual(["bun lint --no-script --type-aware --deny-warnings"]);
  expect(cmdText(taskOf("lint:format"))).toBe("bun fmt --no-script --check");
  expect(cmdText(taskOf("fmt:ts"))).toBe("bun fmt --no-script");
});

test("lint:rust runs the production rules", () => {
  expect(checkCommands("lint:rust")).toEqual([
    "cargo fmt --all -- --check",
    "cargo clippy --workspace --all-targets -- -D warnings",
    "cargo clippy --workspace -- -D warnings -F clippy::unwrap_used -F clippy::expect_used -F clippy::allow_attributes",
  ]);
});

test("lint:go runs gofmt and go vet", () => {
  expect(checkCommands("lint:go")).toEqual([
    'test -z "$(gofmt -l .)" || { gofmt -l .; exit 1; }',
    "go vet ./...",
  ]);
});

test("lint:exceptions runs the exception checker", () => {
  const exceptions = taskOf("lint:exceptions");
  expect(cmdText(exceptions)).toBe("bun scripts/lint/check-exceptions.ts");
  expect(depNames(exceptions)).toEqual(["deps:node"]);
});

test("lint:types fans out to four project leaves and stops at the first failure", () => {
  const types = taskOf("lint:types");
  expect(types.failfast).toBe(true);
  expect(depNames(types)).toEqual([
    "lint:types:root",
    "lint:types:design",
    "lint:types:pi-acp",
    "lint:types:web",
  ]);
});

test("type check leaves use bun check, the web leaf uses svelte-check", () => {
  for (const [leaf, project] of [
    ["root", "."],
    ["design", "scripts/design"],
    ["pi-acp", "crates/pi-acp"],
  ] as const) {
    expect(checkCommands(`lint:types:${leaf}`)).toEqual([`bun check --no-script -p ${project}`]);
  }
  expect(checkCommands("lint:types:web")).toEqual(["bun run --cwd apps/web typecheck"]);
});

test("the web typecheck runs svelte-check on TypeScript 7.1", async () => {
  const web = await readJson("apps/web/package.json", packageJson);
  expect(web.scripts?.typecheck).toBe(
    "svelte-check --tsconfig ./tsconfig.check.json --fail-on-warnings --tsgo",
  );
});

test("tasks that read SvelteKit's generated types sync them first", () => {
  for (const name of ["lint:ts", "lint:types:web"]) {
    expect({ name, synced: depNames(taskOf(name)).includes("web:sync") }).toEqual({
      name,
      synced: true,
    });
  }
});

test("web:sync runs once and notices changed sources and deleted output", () => {
  const sync = taskOf("web:sync");
  expect(sync.run).toBe("once");
  expect(sync.status).toEqual([
    "test -f 'node_modules/$app/tsconfig.json'",
    "test -f .svelte-kit/types/route_meta_data.json",
  ]);
  expect(sync.sources).toEqual(["src/**", "static/**", "*.ts", "package.json", "../../bun.lock"]);
});

test("type checks are never incremental", async () => {
  const web = await readJson("apps/web/package.json", packageJson);
  const commands = Object.entries(tasks)
    .filter(([name]) => name.startsWith("lint:types:"))
    .map(([, task]) => cmdText(task));
  for (const command of [...commands, web.scripts?.typecheck ?? ""]) {
    expect(command).not.toMatch(/(^|\s)(-i|--incremental)(\s|$)/);
  }
});

test("skippable leaves declare complete sources", () => {
  const expected: Record<string, string[]> = {
    "lint:types:root": [
      "tsconfig.json",
      "packages/*/src/**",
      "packages/*/tests/**",
      "packages/adapter-bun/test/**",
      "tests/**",
      "e2e/**",
      "e2e.config.ts",
      "apps/web/package.json",
      "apps/web/*.ts",
      "packages/adapter-bun/*.d.ts",
      "packages/**/*.json",
    ],
    "lint:types:design": ["tsconfig.json", "scripts/design/**"],
    "lint:types:pi-acp": [
      "tsconfig.json",
      "crates/pi-acp/tsconfig.json",
      "crates/pi-acp/extension/**",
    ],
    "lint:types:web": [
      "apps/web/src/**",
      "apps/web/tsconfig.json",
      "apps/web/*.json",
      "packages/**/*.ts",
    ],
    "build:web": [
      "apps/web/src/**",
      "apps/web/*.ts",
      "packages/adapter-bun/**",
      "packages/**/*.json",
    ],
  };
  for (const [name, wanted] of Object.entries(expected)) {
    const sources = taskOf(name).sources ?? [];
    for (const shared of ["bun.lock", "Taskfile.yml", "package.json"]) {
      expect({ name, shared, listed: sources.includes(shared) }).toEqual({
        name,
        shared,
        listed: true,
      });
    }
    for (const source of wanted) {
      expect({ name, source, listed: sources.includes(source) }).toEqual({
        name,
        source,
        listed: true,
      });
    }
  }
  for (const name of ["lint:types:root", "lint:types:web", "build:web"]) {
    expect({ name, sources: taskOf(name).sources }).toEqual({
      name,
      sources: expect.arrayContaining([{ exclude: "packages/**/node_modules/**" }]),
    });
  }
  expect(taskOf("build:web").generates).toEqual(["apps/web/build/server"]);
});

const trackedFiles = async (): Promise<string[]> =>
  (await Bun.$`git ls-files -z`.cwd(ROOT).env(withoutGitEnv(process.env)).text())
    .split("\0")
    .filter(Boolean);

test("language lint sources cover every tracked file", async () => {
  const tracked = await trackedFiles();
  const scripts = /\.(?:[cm]?tsx?|[cm]?js|jsx|svelte|json)$/;
  const candidates: Record<string, string[]> = {
    "lint:ts": tracked.filter(
      (path) => scripts.test(path) && !/^(?:\.e2e\/|(?:docs|openspec)\/.*\.json$)/.test(path),
    ),
    "lint:rust": tracked.filter(
      (path) =>
        path.startsWith("crates/") || ["Cargo.toml", "Cargo.lock", "clippy.toml"].includes(path),
    ),
    "lint:go": tracked.filter((path) => path.startsWith("crates/pi-acp/pig-bridge/")),
  };
  const configuration: Record<string, string[]> = {
    "lint:ts": [".oxlintrc.json", "bunfig.toml", "bun.lock", "Taskfile.yml"],
    "lint:rust": ["Taskfile.yml"],
    "lint:go": ["Taskfile.yml"],
  };
  for (const [name, files] of Object.entries(candidates)) {
    expect({ name, empty: files.length === 0 }).toEqual({ name, empty: false });
    const uncovered = [...files, ...(configuration[name] ?? [])].filter(
      (path) => !covers(name, path),
    );
    expect({ name, uncovered }).toEqual({ name, uncovered: [] });
    expect({ name, gitignore: taskOf(name).use_gitignore }).toEqual({ name, gitignore: true });
  }
});

test("Rust embeds are covered", async () => {
  const sources = (await trackedFiles()).filter(
    (path) => path.startsWith("crates/") && path.endsWith(".rs"),
  );
  const embedded: string[] = [];
  for (const file of sources) {
    const text = await Bun.file(resolve(ROOT, file)).text();
    for (const [, target = ""] of text.matchAll(/\binclude_(?:str|bytes)!\(\s*"([^"]+)"/g)) {
      embedded.push(join(dirname(file), target));
    }
  }
  expect(embedded).toContain("packages/telemetry/tests/scrub.vectors.json");
  expect(embedded.filter((path) => !covers("lint:rust", path))).toEqual([]);
});

test("type error fails the fast check and names the file", async () => {
  const proc = Bun.spawn(
    ["bun", "check", "--no-script", "-p", "tests/repo/fixtures/typecheck-error"],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  expect(code).not.toBe(0);
  expect(out + err).toContain("bad.ts");
});

test("fixture with a type error is outside the root project, lint and format", async () => {
  const root = await Bun.file(resolve(ROOT, "tsconfig.json")).text();
  const lint = await Bun.file(resolve(ROOT, ".oxlintrc.json")).text();
  const fmt = await Bun.file(resolve(ROOT, "bunfig.toml")).text();
  for (const text of [root, lint, fmt]) {
    expect(text).toContain("tests/repo/fixtures/typecheck-error");
  }
});

test("test:macos runs only on darwin", () => {
  expect(taskOf("test:macos").platforms).toEqual(["darwin"]);
});

test("macOS tests run the real sandbox", () => {
  const macos = taskOf("test:macos");
  expect(cmdText(macos)).toBe(
    "scripts/without-git-env.sh bun test ./tests/os/sandbox.os.ts --timeout=60000",
  );
  expect(depNames(macos)).toEqual(["deps:node"]);
});

test("Unit tests leave macOS tests out", async () => {
  const files = await repoFiles(["tests/os/**/*"]);
  expect(files).not.toEqual([]);
  // The names `bun test` discovers on its own.
  const discovered = /[._](test|spec)\.[cm]?[jt]sx?$/;
  expect(files.filter((path) => discovered.test(path))).toEqual([]);
  expect(cmdText(taskOf("test:unit"))).not.toContain("tests/os");
});

test("test:os succeeds on other OSes", async () => {
  const { stdout, code } = await runTask(["test:os", "OS_OVERRIDE=linux"]);
  expect(code).toBe(0);
  expect(stdout).toContain("no OS-specific tests for linux");
});

test("bun tasks require installed dependencies", () => {
  for (const [name, task] of Object.entries(tasks)) {
    const text = cmdText(task);
    if (!/\bbunx?\b/.test(text)) {
      continue;
    }
    expect({ name, deps: depNames(task).includes("deps:node") }).toEqual({ name, deps: true });
    for (const line of text.split("\n")) {
      if (/\bbunx\b/.test(line)) {
        expect({ name, line, pinned: line.includes("bunx --no-install") }).toEqual({
          name,
          line,
          pinned: true,
        });
      }
    }
  }
});

test("root package.json declares no scripts", async () => {
  const pkg = await readJson("package.json", packageJson);
  expect(pkg.scripts).toBeUndefined();
});

test("build:web runs once per task invocation", () => {
  expect(taskOf("build:web").run).toBe("once");
});

test("test tasks drop the git hook environment", () => {
  for (const name of ["test:unit", "test:rust", "test:go", "test:macos", "test:smoke"]) {
    const lines = cmdText(taskOf(name)).split("\n").filter(Boolean);
    const wrapped = lines.every((line) => line.startsWith("scripts/without-git-env.sh "));
    expect({ name, wrapped }).toEqual({ name, wrapped: true });
  }
});
