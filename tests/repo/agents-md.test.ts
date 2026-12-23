import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT } from "./helpers";

const agents = await Bun.file(resolve(ROOT, "AGENTS.md")).text();
const readme = await Bun.file(resolve(ROOT, "README.md")).text();

test("names the commands", () => {
  for (const command of [
    "bun install",
    "task setup",
    "task check",
    "task lint",
    "task lint:types",
    "task lint:ts",
    "task lint:format",
    "task test",
    "task test:unit",
    "task build:web",
    "go-task",
    "lefthook",
  ]) {
    expect(agents).toContain(command);
  }
});

test("README tells contributors to run task setup", () => {
  expect(readme).toContain("task setup");
});

test("names layout and conventions", () => {
  for (const text of [
    "apps/web",
    "packages/",
    "## Adding a package",
    "Bun only",
    "English",
    "coding-standards",
    "TDD",
  ]) {
    expect(agents).toContain(text);
  }
});

test("documents the Rustrak telemetry smoke check", () => {
  const start = agents.indexOf("## Telemetry smoke check (Rustrak)");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(agents.slice(start)).toContain("LIVESPEC_TELEMETRY_DSN");
});

test("Flaky test rule", () => {
  for (const text of [
    "tests/repo/test-determinism.test.ts",
    "time",
    "readiness",
    "shared resource",
  ]) {
    expect(agents).toContain(text);
  }
});

test("Test location rule", () => {
  for (const text of [
    "packages/<name>/tests/",
    "production only",
    "packages/adapter-bun/test/",
    "livespec/no-test-code-in-src",
  ]) {
    expect(agents).toContain(text);
  }
});

test("Comment policy", () => {
  const rules = agents.split("\n").filter((line) => line.startsWith("- Comments:"));
  expect(rules).toHaveLength(1);
  const [rule = ""] = rules;
  for (const text of [
    "production code holds none",
    "JSDoc on a declaration or member",
    "Rust and Go",
    "for its caller",
    "units and preconditions",
    "visible side effects",
    "never says why the code is written this way",
    "Rename or split",
    "a type or a test",
    "debt goes to an issue",
    "owner-approved entry in `lint/exceptions.json`",
    "approves nothing",
    "never approves its own",
    "tool directives included",
    "Test code is free",
    "configuration files are not covered",
  ]) {
    expect(rule).toContain(text);
  }
});

test("documents the test server ports", () => {
  expect(agents).toContain("LIVESPEC_E2E_PORT");
  expect(agents).toContain("free port");
});

test("documents release recovery", () => {
  expect(agents).toContain("pi-acp-v");
  expect(agents).toContain(
    "delete the stray draft release, then re-run all jobs. The publish step refuses to run when a release or draft for the tag already exists.",
  );
});

test("documents the user-journey commands and rule", () => {
  expect(agents).toContain("task e2e:journeys:record");
  expect(agents).toContain("task e2e:journeys:replay");
  expect(agents).toContain("one journey per scenario");
  expect(agents).toContain(".e2e/cache/");
});
