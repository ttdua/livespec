import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { posix, resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/fix-loop/src/";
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

const isTest = (path: string) => path.endsWith(".test.ts");
const allowedDomainImport = (path: string, spec: string) =>
  spec === "@livespec/contracts" ||
  spec === "@livespec/decider" ||
  (spec.startsWith(".") && posix.join(posix.dirname(path), spec).startsWith(DOMAIN));

function domainViolations(path: string, code: string): string[] {
  const out: string[] = [];
  for (const re of IMPORT_PATTERNS) {
    for (const m of code.matchAll(re)) {
      const spec = m[1] ?? "";
      if (!allowedDomainImport(path, spec)) out.push(`${path}: domain imports ${spec}`);
    }
  }
  for (const { re, label } of IMPURE) {
    if (re.test(code)) out.push(`${path}: domain uses ${label}`);
  }
  return out;
}

export function findFixLoopViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, code));
  }
  return violations;
}

describe("fix-loop guard", () => {
  test("Domain stays pure", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findFixLoopViolations(files)).toEqual([]);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findFixLoopViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("impure calls in the domain are reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findFixLoopViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a domain import that leaves the domain is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import type { A } from "../server/ports.ts";' };
    expect(findFixLoopViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("the package imports no module it reaches through a port", async () => {
    const pattern = /@livespec\/(session-pool|units|reviews|changes)\b/;
    const found: string[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      if (pattern.test(await Bun.file(resolve(ROOT, path)).text())) found.push(path);
    }
    expect(found).toEqual([]);
  });

  test("a relative import that stays inside the domain is allowed", () => {
    const f = { path: `${DOMAIN}rules/x.ts`, text: 'import type { A } from "../build.ts";' };
    expect(findFixLoopViolations([f])).toEqual([]);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}store/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findFixLoopViolations(files)).toEqual([]);
  });
});
