import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, repoFiles } from "./helpers";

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
    "task lint:rust",
    "task lint:go",
    "task lint:exceptions",
    "task test",
    "task test:unit",
    "task test:rust",
    "task test:go",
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

test("AGENTS.md describes one runner", async () => {
  for (const text of [
    "task e2e:journeys:replay",
    "task e2e:journeys:record",
    "task e2e:technical:replay",
    "task e2e:technical:record",
    "tests/repo/native-actions.json",
    "free port",
  ]) {
    expect(agents).toContain(text);
  }
  const docs = ["AGENTS.md", ...(await repoFiles(["docs/design/workbench/**/*.md"]))];
  const removed: string[] = [];
  for (const file of docs) {
    const text = await Bun.file(resolve(ROOT, file)).text();
    if (/playwright|LIVESPEC_E2E_PORT/i.test(text)) removed.push(file);
  }
  expect(removed).toEqual([]);
});

test("documents the technical check rule", () => {
  const rule = agents.split("\n").find((line) => line.startsWith("- Technical checks:")) ?? "";
  for (const text of [
    "tests/e2e/<name>.check.ts",
    "openPage",
    "tests/e2e/support",
    "agent.act",
    "expect",
    "agent.assert",
    "waitFor",
    "extract",
    "tests/repo/native-actions.json",
    "task e2e:technical:record -- tests/e2e/<name>.check.ts",
    "bun fmt --no-script .e2e/cache",
    "same PR",
  ]) {
    expect(rule).toContain(text);
  }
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

test("Rust production rules", () => {
  for (const text of ["unwrap", "#[cfg(test)]", "task lint:rust"]) {
    expect(agents).toContain(text);
  }
});

test("Exception rule", () => {
  for (const text of [
    "lint/exceptions.json",
    "lint/strict-level.json",
    "task lint:exceptions",
    "waits for the owner's approval",
  ]) {
    expect(agents).toContain(text);
  }
});

test("names the lint and format configuration", () => {
  expect(agents).toContain("bunfig.toml");
  expect(agents).not.toContain(".oxfmtrc");
});

test("documents skipped lints", () => {
  expect(agents).toContain("task --force lint:rust");
  expect(agents).toContain("task --force lint:go");
});
