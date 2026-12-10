import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/usage/src/";
const DOMAIN = `${SRC}domain/`;

const IMPORT_PATTERNS = [
  /(?<!["'])\bfrom\s*["']([^"']+)["']/g,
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
const TEST_SUPPORT = /(^|\/)(testing|test-support)(\/|\.|$)|fixtures/;
const allowedDomainImport = (spec: string) =>
  spec === "@livespec/contracts" ||
  ((spec.startsWith("./") || spec.startsWith("../")) && !TEST_SUPPORT.test(spec));

function domainViolations(path: string, code: string): string[] {
  const out: string[] = [];
  for (const re of IMPORT_PATTERNS) {
    for (const m of code.matchAll(re)) {
      const spec = m[1] ?? "";
      if (!allowedDomainImport(spec)) out.push(`${path}: domain imports ${spec}`);
    }
  }
  for (const { re, label } of IMPURE) {
    if (re.test(code)) out.push(`${path}: domain uses ${label}`);
  }
  return out;
}

export function findUsageViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, code));
  }
  return violations;
}

describe("usage guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findUsageViolations(files)).toEqual([]);
  });

  test("impure domain code is refused", () => {
    const cases = [
      "export const t = Date.now();",
      "export const e = process.env.X;",
      'import { sql } from "kysely";',
      'import { readFileSync } from "node:fs";',
      'import { file } from "bun:sqlite";',
      'import { usageRecord } from "../testing.ts";',
      'import { rec } from "./fixtures.ts";',
      'import { rec } from "../test-support/metrics-fixtures.ts";',
    ];
    for (const text of cases) {
      const f = { path: `${DOMAIN}x.ts`, text };
      expect(findUsageViolations([f]).some((m) => m.includes(f.path))).toBe(true);
    }
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}persistence/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findUsageViolations(files)).toEqual([]);
  });
});
