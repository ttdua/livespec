import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { isRecord } from "@livespec/contracts";
import { ROOT, readJson, packageJson } from "./helpers";

type Command = string | { cmd?: string; task?: string; if?: string };
type Task = {
  desc?: string;
  failfast?: boolean;
  internal?: boolean;
  run?: string;
  cmds?: Command[];
  deps?: unknown[];
  platforms?: string[];
  preconditions?: unknown[];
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
  "test:unit",
  "test:rust",
  "test:go",
  "test:macos",
  "e2e:playwright",
  "e2e:journeys:replay",
  "e2e:journeys:record",
  "test:smoke",
  "build:web",
  "build:pi-acp",
  "dev:web",
  "e2e:data",
  "deps:node",
];

async function runTask(args: string[]) {
  const proc = Bun.spawn(["task", ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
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
  expect(JSON.stringify(unit.cmds)).toContain("bun test --parallel");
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
  ]);
  expect(depNames(taskOf("test"))).toEqual(["test:unit", "test:rust", "test:go"]);
  expect(taskOf("e2e").cmds).toEqual([{ task: "e2e:playwright" }, { task: "e2e:journeys:replay" }]);
  expect(depNames(taskOf("build"))).toEqual(["build:web", "build:pi-acp"]);
});

test("warnings fail lint and web typecheck", async () => {
  const web = await readJson("apps/web/package.json", packageJson);
  expect(cmdText(taskOf("lint:ts"))).toContain("--deny-warnings");
  expect(web.scripts?.typecheck).toContain("--fail-on-warnings");
});

test("typecheck covers the TypeScript outside the root project", () => {
  const text = cmdText(taskOf("lint:types"));
  for (const fragment of [
    "tsc -p .",
    "tsc -p scripts/design",
    "tsc -p crates/pi-acp",
    "bun run --cwd apps/web typecheck",
  ]) {
    expect(text).toContain(fragment);
  }
});

test("test:macos runs only on darwin", () => {
  expect(taskOf("test:macos").platforms).toEqual(["darwin"]);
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
