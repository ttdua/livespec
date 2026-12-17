import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/reviews/src/";
const DOMAIN = `${SRC}domain/`;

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
  { re: /\bcrypto\./, label: "crypto." },
  { re: /\bBun\./, label: "Bun." },
  { re: /\bprocess\./, label: "process." },
];

const FORBIDDEN_PACKAGES = [
  "@livespec/changes",
  "@livespec/requests",
  "@livespec/repo-git",
  "@livespec/decider",
  "@livespec/di",
  "@livespec/units",
  "@livespec/shapings",
];

const isTest = (path: string) => path.endsWith(".test.ts");
const isRelative = (spec: string) => spec.startsWith("./") || spec.startsWith("../");
const allowedDomainImport = (spec: string) => spec === "@livespec/contracts" || isRelative(spec);
const isForbiddenPackage = (spec: string) =>
  FORBIDDEN_PACKAGES.some((name) => spec === name || spec.startsWith(`${name}/`));

function importsOf(code: string): string[] {
  return IMPORT_PATTERNS.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] ?? ""));
}

function domainViolations(path: string, code: string): string[] {
  const out: string[] = [];
  for (const spec of importsOf(code)) {
    if (!allowedDomainImport(spec)) out.push(`${path}: domain imports ${spec}`);
  }
  for (const { re, label } of IMPURE) {
    if (re.test(code)) out.push(`${path}: domain uses ${label}`);
  }
  return out;
}

function packageViolations(path: string, code: string): string[] {
  return importsOf(code)
    .filter(isForbiddenPackage)
    .map((spec) => `${path}: imports ${spec}`);
}

export function findReviewsViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC)) continue;
    const code = stripComments(text);
    violations.push(...packageViolations(path, code));
    if (path.startsWith(DOMAIN) && !isTest(path)) violations.push(...domainViolations(path, code));
  }
  return violations;
}

describe("reviews guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findReviewsViolations(files)).toEqual([]);
  });

  test("a domain import of valibot or kysely is reported", () => {
    const files = [
      { path: `${DOMAIN}x.ts`, text: 'import * as v from "valibot";' },
      { path: `${DOMAIN}y.ts`, text: 'import { sql } from "kysely";' },
    ];
    expect(findReviewsViolations(files).length).toBe(2);
  });

  test("a domain import of references is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import type { A } from "@livespec/references";' };
    expect(findReviewsViolations([f]).length).toBe(1);
  });

  test.each([
    "Date.now()",
    "new Date()",
    "Math.random()",
    "crypto.randomUUID()",
    "Bun.file",
    "process.env",
  ])("impure %s in the domain is reported", (code) => {
    const f = { path: `${DOMAIN}x.ts`, text: `export const t = ${code};` };
    expect(findReviewsViolations([f]).length).toBe(1);
  });

  test.each(FORBIDDEN_PACKAGES)("import of %s anywhere in the package is reported", (name) => {
    const f = { path: `${SRC}server/x.ts`, text: `import { a } from "${name}";` };
    expect(findReviewsViolations([f]).length).toBe(1);
  });

  test("a subpath of a forbidden package is reported", () => {
    const f = { path: `${SRC}server/x.ts`, text: 'import { a } from "@livespec/decider/rules";' };
    expect(findReviewsViolations([f]).length).toBe(1);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}server/x.ts`, text: 'import { createHash } from "node:crypto"; Date.now();' },
    ];
    expect(findReviewsViolations(files)).toEqual([]);
  });
});
