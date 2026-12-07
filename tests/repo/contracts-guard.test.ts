import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, readJson, type PackageJson } from "./helpers.ts";

const SRC = "packages/contracts/src/";

type SourceFile = { path: string; text: string };

const IMPORT_PATTERNS = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']/g,
  /\brequire\s*\(\s*["']([^"']+)["']/g,
];

const AMBIENT_PATTERNS = [
  /\bDate\.now\(/,
  /new Date\(\s*\)/,
  /Math\.random\(/,
  /crypto\.randomUUID\(/,
  /\bBun\./,
];

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/.*$/gm, "$1");
}

function specifiers(text: string): string[] {
  return IMPORT_PATTERNS.flatMap((re) => [...text.matchAll(re)].map((m) => m[1] ?? ""));
}

const isTest = (path: string) => path.endsWith(".test.ts");
const under = (path: string, dir: string) => path.includes(`/${dir}/`);

export function findViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    const code = stripComments(text);
    const specs = specifiers(code);
    if (!under(path, "system") && !under(path, "testing") && !isTest(path)) {
      for (const spec of specs) {
        if (!spec.startsWith("./") && !spec.startsWith("../")) {
          violations.push(`${path}: foreign import "${spec}"`);
        }
      }
    }
    if (!under(path, "testing") && !isTest(path) && specs.includes("bun:test")) {
      violations.push(`${path}: imports bun:test`);
    }
    if (!under(path, "system") && !isTest(path)) {
      for (const re of AMBIENT_PATTERNS) {
        if (re.test(code)) violations.push(`${path}: ambient call matching ${re}`);
      }
    }
  }
  return violations;
}

async function loadSources(): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
    files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
  }
  return files;
}

describe("contracts guard", () => {
  test("declares no dependencies", async () => {
    const pkg = await readJson<PackageJson>("packages/contracts/package.json");
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
  });

  test("sources are infrastructure-free", async () => {
    const files = await loadSources();
    expect(files.length).toBeGreaterThan(0);
    expect(findViolations(files)).toEqual([]);
  });
});

describe("findViolations", () => {
  const f = (path: string, text: string) => [{ path: `${SRC}${path}`, text }];

  test("flags foreign imports in ports", () => {
    const v = findViolations(f("ports/x/port.ts", 'import { a } from "node:fs";'));
    expect(v.some((m) => m.includes("ports/x/port.ts"))).toBe(true);
  });

  test("flags a bare bun:test import", () => {
    const v = findViolations(f("ports/x/port.ts", 'import "bun:test";'));
    expect(v.some((m) => m.includes("bun:test"))).toBe(true);
  });

  test("flags re-exports from packages", () => {
    expect(findViolations(f("ports/x/port.ts", 'export * from "pkg";')).length).toBe(1);
  });

  test("flags dynamic import and require", () => {
    expect(findViolations(f("ports/x/a.ts", 'const a = await import("pkg");')).length).toBe(1);
    expect(findViolations(f("ports/x/b.ts", 'const b = require("pkg");')).length).toBe(1);
  });

  test("flags ambient time in a fake", () => {
    const v = findViolations(f("ports/x/fake.ts", "const t = Date.now();"));
    expect(v.some((m) => m.includes("ports/x/fake.ts"))).toBe(true);
  });

  test("ignores commented calls", () => {
    expect(findViolations(f("ports/x/fake.ts", "// Date.now()\n/* Math.random() */"))).toEqual([]);
  });

  test("still flags a call after a URL-like string", () => {
    const v = findViolations(f("ports/x/fake.ts", 'const u = "mem://x"; Date.now();'));
    expect(v.length).toBe(1);
  });

  test("allows system, testing and test files their exceptions", () => {
    expect(findViolations(f("system/clock.ts", "Date.now(); import 'node:fs';"))).toEqual([]);
    expect(findViolations(f("testing/x.ts", 'import { test } from "bun:test";'))).toEqual([]);
    expect(
      findViolations(f("kernel/x.test.ts", 'import { test } from "bun:test"; Date.now();')),
    ).toEqual([]);
  });
});

const ENTRIES = ["index.ts", "fakes/index.ts", "system/index.ts"];

function reachable(files: SourceFile[], entry: string): SourceFile[] {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const seen = new Set<string>();
  const queue = [`${SRC}${entry}`];
  while (queue.length > 0) {
    const path = queue.pop() as string;
    if (seen.has(path)) continue;
    seen.add(path);
    const text = byPath.get(path)?.text;
    if (text === undefined) continue;
    for (const spec of specifiers(stripComments(text))) {
      if (spec.startsWith(".")) queue.push(resolve("/", path, "..", spec).slice(1));
    }
  }
  return [...seen].flatMap((path) => byPath.get(path) ?? []);
}

describe("entries", () => {
  test("entries never reach bun:test", async () => {
    const files = await loadSources();
    for (const entry of ENTRIES) {
      const modules = reachable(files, entry);
      expect(modules.length).toBeGreaterThan(1);
      const offenders = modules.filter((m) =>
        specifiers(stripComments(m.text)).includes("bun:test"),
      );
      expect(offenders.map((m) => m.path)).toEqual([]);
    }
  });
});
