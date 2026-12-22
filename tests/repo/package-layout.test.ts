import { isRecord } from "@livespec/contracts";
import { Glob } from "bun";
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as v from "valibot";
import { ROOT, readJson } from "./helpers";

const TEST_ENTRIES = new Set(["./fakes", "./testing"]);
const manifest = v.object({ exports: v.optional(v.record(v.string(), v.unknown())) });
const inTests = (target: string): boolean => target.startsWith("./tests/");
const tsconfig = v.object({ include: v.array(v.string()) });

/** Every file an `exports` value points at, through its conditions. */
function targetsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return isRecord(value) ? Object.values(value).flatMap(targetsOf) : [];
}

test("package test entries resolve to tests/", async () => {
  const wrong: string[] = [];
  let checked = 0;
  for await (const path of new Glob("packages/*/package.json").scan({ cwd: ROOT })) {
    const { exports = {} } = await readJson(path, manifest);
    for (const [key, value] of Object.entries(exports)) {
      const targets = targetsOf(value);
      if (!TEST_ENTRIES.has(key)) {
        if (targets.some(inTests)) wrong.push(`${path}: ${key} points into tests/`);
        continue;
      }
      checked += 1;
      const resolves = targets.every(
        (target) => inTests(target) && existsSync(resolve(ROOT, dirname(path), target)),
      );
      if (targets.length === 0 || !resolves) wrong.push(`${path}: ${key} -> ${targets.join(", ")}`);
    }
  }

  expect(wrong).toEqual([]);
  expect(checked).toBeGreaterThan(0);
});

test("no package but the fork has a test/ folder", () => {
  const proc = Bun.spawnSync(["git", "ls-files", "packages/*/test/*"], { cwd: ROOT });
  expect(proc.exitCode).toBe(0);
  const packages = new Set(
    proc.stdout
      .toString()
      .split("\n")
      .filter((file) => file !== "")
      .map((file) => file.split("/").slice(0, 2).join("/")),
  );

  expect([...packages]).toEqual(["packages/adapter-bun"]);
});

test("package tests are type checked", async () => {
  const { include } = await readJson("tsconfig.json", tsconfig);

  expect(include).toEqual(
    expect.arrayContaining(["packages/*/src", "packages/*/tests", "packages/adapter-bun/test"]),
  );
  expect(include).not.toContain("packages/*/test");
});
