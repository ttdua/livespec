import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { isRecord } from "@livespec/contracts";
import * as v from "valibot";
import { ROOT, readJson, repoFiles, stripComments, packageJson } from "./helpers.ts";

const DI = "@livespec/di";
const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

type SourceFile = { path: string; text: string };
type Manifest = { path: string; json: Record<string, unknown> };

const IMPORT_PATTERNS = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']/g,
  /\brequire\s*\(\s*["']([^"']+)["']/g,
];

const isDi = (spec: string) => spec === DI || spec.startsWith(`${DI}/`);
const exempt = (path: string) => !path.startsWith("packages/") || path.startsWith("packages/di/");

export function findDiViolations(files: SourceFile[], manifests: Manifest[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (exempt(path)) continue;
    const code = stripComments(text);
    for (const re of IMPORT_PATTERNS) {
      for (const m of code.matchAll(re)) {
        if (isDi(m[1] ?? "")) violations.push(`${path}: imports ${DI}`);
      }
    }
  }
  for (const { path, json } of manifests) {
    if (exempt(path)) continue;
    for (const field of DEP_FIELDS) {
      const deps = json[field];
      if (isRecord(deps) && DI in deps) violations.push(`${path}: declares ${DI} in ${field}`);
    }
  }
  return violations;
}

async function scan<T>(pattern: string, load: (path: string) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const path of new Glob(pattern).scan({ cwd: ROOT })) out.push(await load(path));
  return out;
}

describe("di guard", () => {
  test("invariant holds on the repository", async () => {
    const files = await Promise.all(
      (await repoFiles(["packages/*/{src,tests}/**/*.ts"])).map(async (path) => ({
        path,
        text: await Bun.file(resolve(ROOT, path)).text(),
      })),
    );
    const manifests = await scan("packages/*/package.json", async (path) => ({
      path,
      json: await readJson(path, v.record(v.string(), v.unknown())),
    }));
    expect(findDiViolations(files, manifests)).toEqual([]);
  });

  test("a violation is reported", () => {
    const files = [
      { path: "packages/store/src/x.ts", text: 'import { token } from "@livespec/di";' },
    ];
    const found = findDiViolations(files, []);
    expect(found.some((m) => m.includes("packages/store/src/x.ts"))).toBe(true);
  });

  test("all import forms are reported", () => {
    const text = [
      'import type { Scope } from "@livespec/di";',
      'import "@livespec/di";',
      'const a = await import("@livespec/di");',
      'const b = require("@livespec/di");',
    ].join("\n");
    expect(findDiViolations([{ path: "packages/a/src/x.ts", text }], []).length).toBe(4);
  });

  test("a declared dependency is reported", () => {
    const manifests = [
      { path: "packages/store/package.json", json: { dependencies: { [DI]: "workspace:*" } } },
    ];
    const found = findDiViolations([], manifests);
    expect(found.some((m) => m.includes("packages/store/package.json"))).toBe(true);
  });

  test("packages/di itself and apps/web are allowed", () => {
    const files = [
      { path: "packages/di/src/x.ts", text: 'import { a } from "@livespec/di";' },
      { path: "apps/web/src/x.ts", text: 'import { a } from "@livespec/di";' },
    ];
    const manifests = [{ path: "packages/di/package.json", json: { dependencies: { [DI]: "x" } } }];
    expect(findDiViolations(files, manifests)).toEqual([]);
  });

  test("packages/di declares no dependencies", async () => {
    const pkg = await readJson("packages/di/package.json", packageJson);
    expect(pkg.name).toBe(DI);
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
  });
});
