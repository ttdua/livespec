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
