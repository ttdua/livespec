import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, repoFiles, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/shapings/src/";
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
  { re: /\bcrypto\.randomUUID\(/, label: "crypto.randomUUID()" },
  { re: /\bBun\./, label: "Bun." },
  { re: /\bprocess\./, label: "process." },
];

const isTest = (path: string) => path.endsWith(".test.ts");
const allowedDomainImport = (spec: string) =>
  spec === "@livespec/contracts" || spec.startsWith("./") || spec.startsWith("../");

const importsOf = (code: string): string[] =>
  IMPORT_PATTERNS.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] ?? ""));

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

export function findShapingsViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, code));
  }
  return violations;
}

const REVIEW_ENTRY_ALLOWED = [
  /^packages\/shapings\//,
  /^apps\/web\/src\/lib\/server\/composition\//,
];

const REVIEW_PATH = /(^|\/)shapings\/src\/review(\/|$)/;
const isReviewEntry = (spec: string) =>
  spec === "@livespec/shapings/review" || REVIEW_PATH.test(spec);

/** Files outside the allowed places that import the review decisions entry. */
export function findReviewEntryImports(files: SourceFile[]): string[] {
  return files
    .filter(({ path }) => !REVIEW_ENTRY_ALLOWED.some((re) => re.test(path)))
    .filter(({ text }) => importsOf(stripComments(text)).some(isReviewEntry))
    .map(({ path }) => path);
}

describe("shapings guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findShapingsViolations(files)).toEqual([]);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findShapingsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("impure calls in the domain are reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findShapingsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}persistence/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findShapingsViolations(files)).toEqual([]);
  });
});

describe("shapings guard: only the composition root decides a review", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for (const path of await repoFiles([
      "packages/**/*.{ts,tsx,js,mjs,cjs,mts,cts,svelte}",
      "apps/web/src/**/*.{ts,js,svelte}",
      "apps/web/*.{ts,js}",
    ])) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(findReviewEntryImports(files)).toEqual([]);
  });

  test("every way to import the entry from mcp is reported", () => {
    const files = [
      'import { approveInUnit } from "@livespec/shapings/review";',
      'const m = await import("@livespec/shapings/review");',
      'export * from "@livespec/shapings/review";',
      'import { approveInUnit } from "../../shapings/src/review/decisions.ts";',
    ].map((text, i) => ({ path: `packages/mcp/src/x${i}.ts`, text }));
    files.push({
      path: "packages/mcp/tests/x.ts",
      text: 'import { approveInUnit } from "@livespec/shapings/review";',
    });
    expect(findReviewEntryImports(files)).toEqual(files.map((f) => f.path));
  });

  test("a web file outside the composition root is reported", () => {
    const f = {
      path: "apps/web/src/lib/features/dialogs/server/a.ts",
      text: 'import { approveInUnit } from "@livespec/shapings/review";',
    };
    expect(findReviewEntryImports([f])).toEqual([f.path]);
  });

  test("the package, the composition root and other entries are not reported", () => {
    const review = 'import { approveInUnit } from "@livespec/shapings/review";';
    const files = [
      { path: "packages/shapings/src/x.ts", text: review },
      { path: "apps/web/src/lib/server/composition/x.ts", text: review },
      { path: "packages/mcp/src/x.ts", text: 'import { a } from "@livespec/shapings";' },
      { path: "packages/mcp/src/y.ts", text: 'import { a } from "../../shapings/src/reviews.ts";' },
    ];
    expect(findReviewEntryImports(files)).toEqual([]);
  });
});
