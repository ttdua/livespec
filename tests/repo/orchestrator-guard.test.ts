import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/orchestrator/src/";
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
  spec === "@livespec/contracts" ||
  spec === "@livespec/references" ||
  spec.startsWith("./") ||
  spec.startsWith("../");

const PI_SCOPE = "@earendil-works/";
const MAY_USE_PI = [`${SRC}runtime/`, `${SRC}testing/`];

function importsOf(code: string): string[] {
  return IMPORT_PATTERNS.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] ?? ""));
}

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

export function findOrchestratorViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, code));
    if (!MAY_USE_PI.some((dir) => path.startsWith(dir))) {
      for (const spec of importsOf(code)) {
        if (spec.startsWith(PI_SCOPE)) violations.push(`${path}: imports ${spec}`);
      }
    }
  }
  return violations;
}

describe("orchestrator guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findOrchestratorViolations(files)).toEqual([]);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findOrchestratorViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("impure calls in the domain are reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findOrchestratorViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("@earendil-works imports are reported outside runtime and testing", () => {
    const code = 'import { x } from "@earendil-works/pi-durable";';
    const bad = { path: `${SRC}server/x.ts`, text: code };
    expect(findOrchestratorViolations([bad]).some((m) => m.includes(bad.path))).toBe(true);
    const fine = [`${SRC}runtime/x.ts`, `${SRC}testing/x.ts`].map((path) => ({ path, text: code }));
    expect(findOrchestratorViolations(fine)).toEqual([]);
  });

  test("the domain may import references but not stores", () => {
    const ok = { path: `${DOMAIN}x.ts`, text: 'import { a } from "@livespec/references";' };
    expect(findOrchestratorViolations([ok])).toEqual([]);
    const bad = { path: `${DOMAIN}y.ts`, text: 'import { a } from "@livespec/references/server";' };
    expect(findOrchestratorViolations([bad]).length).toBe(1);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}persistence/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findOrchestratorViolations(files)).toEqual([]);
  });
});
