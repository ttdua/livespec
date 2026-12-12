import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { isRecord } from "@livespec/contracts";
import { ROOT, readJson, workspaceManifests, type PackageJson } from "./helpers";

const pkg = await readJson<PackageJson>("package.json");

function isBunAtLeast_1_4(spec: string): boolean {
  const match = /^bun@(\d+)\.(\d+)\.(\d+)$/.exec(spec);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 1 || (major === 1 && minor >= 4);
}

test("isBunAtLeast_1_4 accepts 1.4+ and rejects older or patch-less specs", () => {
  for (const spec of ["bun@1.4.0", "bun@1.10.2", "bun@2.0.0"]) {
    expect(isBunAtLeast_1_4(spec)).toBe(true);
  }
  for (const spec of ["bun@1.3.9", "npm@10.0.0", "bun@1.4"]) {
    expect(isBunAtLeast_1_4(spec)).toBe(false);
  }
});

test("root declares apps/* and packages/* workspaces", () => {
  expect(pkg.workspaces).toEqual(["apps/*", "packages/*"]);
});

test("root declares Bun 1.4 or later", () => {
  expect(isBunAtLeast_1_4(pkg.packageManager ?? "")).toBe(true);
  expect(pkg.engines?.bun).toBe(">=1.4");
});

test("only the Bun lockfile exists", () => {
  expect(existsSync(`${ROOT}/bun.lock`)).toBe(true);
  for (const lock of ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"]) {
    expect(existsSync(`${ROOT}/${lock}`)).toBe(false);
  }
});

test("workspaces are linked", async () => {
  const lock: unknown = Bun.JSONC.parse(await Bun.file(`${ROOT}/bun.lock`).text());
  if (!isRecord(lock) || !isRecord(lock.workspaces)) throw new Error("bun.lock has no workspaces");
  const workspaces = lock.workspaces;
  const manifests = (await workspaceManifests()).filter((m) => m.path !== "package.json");
  const dirs = manifests.map((m) => m.path.replace(/\/package\.json$/, ""));
  expect(dirs).toContain("apps/web");
  for (const { path, json } of manifests) {
    const dir = path.replace(/\/package\.json$/, "");
    const entry = workspaces[dir];
    expect(isRecord(entry) ? entry.name : undefined).toBe(json.name);
  }
});
