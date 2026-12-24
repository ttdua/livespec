import { expect, test } from "bun:test";
import { ROOT } from "./helpers";

function isIgnored(path: string): boolean {
  const proc = Bun.spawnSync(["git", "check-ignore", "-q", path], { cwd: ROOT });
  return proc.exitCode === 0;
}

test("generated and local files are ignored", () => {
  for (const path of [
    "node_modules/x",
    "apps/web/.svelte-kit/x",
    "apps/web/build/x",
    "packages/sample/dist/x",
    ".env",
    ".env.local",
    ".e2e/report.json",
    ".e2e/results/x",
    ".e2e/logs/app.log",
    ".e2e/data/x",
    ".e2e/journeys/report.json",
    ".e2e/technical/report.json",
    ".e2e/run/journeys/data/x",
    ".task/x",
  ]) {
    expect({ path, ignored: isIgnored(path) }).toEqual({ path, ignored: true });
  }
});

test("example env file is not ignored", () => {
  expect(isIgnored(".env.example")).toBe(false);
});

test("e2e replay cache is committed, not ignored", () => {
  expect(isIgnored(".e2e/cache/x")).toBe(false);
});
