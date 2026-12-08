import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/model-pools/src/";
const DOMAIN = `${SRC}domain/`;
const ROOT_ENTRY = `${SRC}index.ts`;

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

const ROOT_FORBIDDEN = ["kysely", "@agentclientprotocol/sdk", "@earendil-works/pi-ai", "./server"];

const isTest = (path: string) => path.endsWith(".test.ts");
const allowedDomainImport = (spec: string) =>
  spec === "@livespec/contracts" || spec.startsWith("./") || spec.startsWith("../");

function importSpecs(code: string): string[] {
  return IMPORT_PATTERNS.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] ?? ""));
}

function domainViolations(path: string, code: string): string[] {
  const out: string[] = [];
  for (const spec of importSpecs(code)) {
    if (!allowedDomainImport(spec)) out.push(`${path}: domain imports ${spec}`);
  }
  for (const { re, label } of IMPURE) {
    if (re.test(code)) out.push(`${path}: domain uses ${label}`);
  }
  return out;
}

function rootEntryViolations(path: string, code: string): string[] {
  const out: string[] = [];
  for (const spec of importSpecs(code)) {
    if (ROOT_FORBIDDEN.some((f) => spec === f || spec.startsWith(`${f}/`))) {
      out.push(`${path}: root entry imports ${spec}`);
    }
  }
  return out;
}

export function findModelPoolsViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, code));
    if (path === ROOT_ENTRY) violations.push(...rootEntryViolations(path, code));
  }
  return violations;
}

describe("model-pools guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findModelPoolsViolations(files)).toEqual([]);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findModelPoolsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("impure calls in the domain are reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findModelPoolsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a root entry importing the server is reported", () => {
    const f = { path: ROOT_ENTRY, text: 'export * from "./server/index.ts";' };
    expect(findModelPoolsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a root entry importing the ACP SDK is reported", () => {
    const f = { path: ROOT_ENTRY, text: 'import { x } from "@agentclientprotocol/sdk";' };
    expect(findModelPoolsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}store/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
      { path: `${SRC}server/x.ts`, text: 'import { x } from "@earendil-works/pi-ai";' },
    ];
    expect(findModelPoolsViolations(files)).toEqual([]);
  });
});
