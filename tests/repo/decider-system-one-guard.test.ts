import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/decider-system-one/src/domain/";

const IMPORT_PATTERNS = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']/g,
  /\brequire\s*\(\s*["']([^"']+)["']/g,
];

const IMPURE: { re: RegExp; label: string }[] = [
  { re: /\bDate\.now\(/, label: "Date.now()" },
  { re: /\bnew Date\(\s*\)/, label: "new Date()" },
  { re: /\bMath\.random\(/, label: "Math.random()" },
  { re: /\bcrypto\.randomUUID\(/, label: "crypto.randomUUID()" },
  { re: /\bBun\./, label: "Bun." },
  { re: /\bprocess\./, label: "process." },
];

const isTest = (path: string) => path.endsWith(".test.ts");
const allowedImport = (spec: string) =>
  spec === "@livespec/contracts" ||
  spec === "@livespec/decider" ||
  spec.startsWith("./") ||
  spec.startsWith("../");

function importSpecs(code: string): string[] {
  return IMPORT_PATTERNS.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] ?? ""));
}

export function findSystemOneViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    for (const spec of importSpecs(code)) {
      if (!allowedImport(spec)) violations.push(`${path}: imports ${spec}`);
    }
    for (const { re, label } of IMPURE) {
      if (re.test(code)) violations.push(`${path}: uses ${label}`);
    }
  }
  return violations;
}

describe("decider-system-one purity guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findSystemOneViolations(files)).toEqual([]);
  });

  test("a foreign import is reported", () => {
    const f = { path: `${SRC}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findSystemOneViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("an impure call is reported", () => {
    const f = { path: `${SRC}x.ts`, text: "export const t = Date.now();" };
    expect(findSystemOneViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("comments are ignored", () => {
    const f = { path: `${SRC}x.ts`, text: "// process. and Date.now()" };
    expect(findSystemOneViolations([f])).toEqual([]);
  });

  test("tests may use anything", () => {
    const f = { path: `${SRC}x.test.ts`, text: "Date.now(); process.env;" };
    expect(findSystemOneViolations([f])).toEqual([]);
  });
});

describe("decider-system-one purity guard: randomness", () => {
  test("Math.random() is reported", () => {
    const f = { path: `${SRC}x.ts`, text: "export const r = Math.random();" };
    expect(findSystemOneViolations([f]).some((m) => m.includes("Math.random()"))).toBe(true);
  });
});

describe("decider-system-one purity guard: tuning", () => {
  test("Tuning logic is pure", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}tuning/**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.some((f) => f.path.endsWith("tuning/step.ts"))).toBe(true);
    expect(findSystemOneViolations(files)).toEqual([]);
    const impure = { path: `${SRC}tuning/x.ts`, text: "export const t = Date.now();" };
    expect(findSystemOneViolations([impure])).toHaveLength(1);
  });
});
