import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { ROOT, readJson, type PackageJson } from "./helpers";

const pkg = await readJson<PackageJson>("package.json");

test("root declares apps/* and packages/* workspaces", () => {
  expect(pkg.workspaces).toEqual(["apps/*", "packages/*"]);
});

test("root declares Bun 1.4 or later", () => {
  expect(pkg.packageManager).toMatch(/^bun@1\.(4|[5-9]|\d{2,})\./);
  expect(pkg.engines?.bun).toBe(">=1.4");
});

test("only the Bun lockfile exists", () => {
  expect(existsSync(`${ROOT}/bun.lock`)).toBe(true);
  for (const lock of ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"]) {
    expect(existsSync(`${ROOT}/${lock}`)).toBe(false);
  }
});

test("workspaces are linked", async () => {
  const lock = Bun.JSONC.parse(await Bun.file(`${ROOT}/bun.lock`).text()) as {
    workspaces: Record<string, { name?: string }>;
  };
  expect(lock.workspaces["packages/sample"]?.name).toBe("@livespec/sample");
  expect(lock.workspaces["apps/web"]?.name).toBe("@livespec/web");
});
