import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/projects/src/";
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

export function findProjectsViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, code));
    if (/\bAgentSessionPort\b/.test(code)) violations.push(`${path}: mentions AgentSessionPort`);
  }
  return violations;
}

describe("projects guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findProjectsViolations(files)).toEqual([]);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findProjectsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("impure calls in the domain are reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findProjectsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("AgentSessionPort anywhere in src is reported", () => {
    const f = { path: `${SRC}service/x.ts`, text: "type A = AgentSessionPort;" };
    expect(findProjectsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}persistence/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findProjectsViolations(files)).toEqual([]);
  });
});
