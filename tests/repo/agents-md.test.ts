import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT } from "./helpers";

const agents = await Bun.file(resolve(ROOT, "AGENTS.md")).text();

test("names the commands", () => {
  for (const command of [
    "bun install",
    "bun run check",
    "bun run typecheck",
    "bun run lint",
    "bun run format:check",
    "bun run test",
    "bun run build",
  ]) {
    expect(agents).toContain(command);
  }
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

test("Flaky test rule and template", async () => {
  for (const text of [
    "tests/repo/test-determinism.test.ts",
    "time",
    "readiness",
    "shared resource",
  ]) {
    expect(agents).toContain(text);
  }
  const template = await Bun.file(resolve(ROOT, ".github/ISSUE_TEMPLATE/flaky-test.md")).text();
  for (const text of ["Symptom", "Failing run", "Class", "Root cause evidence", "Guard"]) {
    expect(template).toContain(text);
  }
});

test("documents the test server ports", () => {
  expect(agents).toContain("LIVESPEC_E2E_PORT");
  expect(agents).toContain("free port");
});

test("documents the user-journey commands and rule", () => {
  expect(agents).toContain("test:journeys");
  expect(agents).toContain("test:journeys:replay");
  expect(agents).toContain("one journey per scenario");
  expect(agents).toContain(".e2e/cache/");
});
