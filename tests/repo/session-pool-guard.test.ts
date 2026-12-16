import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { dirname, resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/session-pool/src/";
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

const DECIDER_ROOT = "@livespec/decider-system-one";

const ROOT_FORBIDDEN = ["kysely", "node:fs", "@agentclientprotocol/sdk", "./server", "./acp"];

const isTest = (path: string) => path.endsWith(".test.ts");

function allowedDomainImport(path: string, spec: string): boolean {
  if (spec === "@livespec/contracts") return true;
  if (!spec.startsWith("./") && !spec.startsWith("../")) return false;
  const target = resolve("/", dirname(path), spec).slice(1);
  return target.startsWith(DOMAIN);
}

function importSpecs(code: string): string[] {
  return IMPORT_PATTERNS.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] ?? ""));
}

function domainViolations(path: string, code: string): string[] {
  const out: string[] = [];
  for (const spec of importSpecs(code)) {
    if (!allowedDomainImport(path, spec)) out.push(`${path}: domain imports ${spec}`);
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

export function findSessionPoolViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    const code = stripComments(text);
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, code));
    if (path === ROOT_ENTRY) violations.push(...rootEntryViolations(path, code));
    if (importSpecs(code).includes(DECIDER_ROOT)) {
      violations.push(
        `${path}: imports ${DECIDER_ROOT}; trigger kinds come from @livespec/contracts`,
      );
    }
  }
  return violations;
}

describe("session-pool guard", () => {
  test("Domain stays free of infrastructure", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findSessionPoolViolations(files)).toEqual([]);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findSessionPoolViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a domain import of the sdk is reported", () => {
    const f = {
      path: `${DOMAIN}x.ts`,
      text: 'import { C } from "@agentclientprotocol/sdk/client";',
    };
    expect(findSessionPoolViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("relative domain imports leaving the domain are reported", () => {
    const texts = [
      'import "../store/x.ts";',
      'import "../server/x.ts";',
      'import "../adapters/x.ts";',
    ];
    for (const text of texts) {
      expect(findSessionPoolViolations([{ path: `${DOMAIN}x.ts`, text }]).length).toBe(1);
    }
  });

  test("relative imports inside the domain are allowed", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { a } from "./values.ts";' };
    expect(findSessionPoolViolations([f])).toEqual([]);
  });

  test("impure calls in the domain are reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findSessionPoolViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a root entry importing the server is reported", () => {
    const f = { path: ROOT_ENTRY, text: 'export * from "./server/index.ts";' };
    expect(findSessionPoolViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a root entry importing the sdk is reported", () => {
    const f = { path: ROOT_ENTRY, text: 'import { x } from "@agentclientprotocol/sdk/client";' };
    expect(findSessionPoolViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a root entry importing node:fs is reported", () => {
    const f = { path: ROOT_ENTRY, text: 'import { x } from "node:fs";' };
    expect(findSessionPoolViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a non-test import of the decider root entry is reported", () => {
    const f = {
      path: `${SRC}store/x.ts`,
      text: 'import { MILESTONE_KINDS } from "@livespec/decider-system-one";',
    };
    expect(findSessionPoolViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}store/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findSessionPoolViolations(files)).toEqual([]);
  });
});
