import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { dirname, resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/mcp/src/";
const DOMAIN = `${SRC}domain/`;
const ENTRY = `${SRC}index.ts`;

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

const DOMAIN_PACKAGES = ["@livespec/contracts", "valibot", "@valibot/to-json-schema"];

const isTest = (path: string) => path.endsWith(".test.ts");
const isRelative = (spec: string) => spec.startsWith("./") || spec.startsWith("../");
const allowedDomainImport = (spec: string) => DOMAIN_PACKAGES.includes(spec) || isRelative(spec);
const WORKFLOW_PACKAGES = [
  "@livespec/shapings",
  "@livespec/requests",
  "@livespec/inputs",
  "@livespec/session-pool",
  "@livespec/scouts",
  "@livespec/changes",
  "@livespec/orchestrator",
];
const DOCS = "@livespec/durable-docs";
const isDocsStorage = (spec: string) =>
  spec !== `${DOCS}/content` && (spec === DOCS || spec.startsWith(`${DOCS}/`));
const isWorkflowPackage = (spec: string) =>
  WORKFLOW_PACKAGES.some((pkg) => spec === pkg || spec.startsWith(`${pkg}/`));
const forbiddenInRoot = (spec: string) =>
  isWorkflowPackage(spec) ||
  isDocsStorage(spec) ||
  spec === "kysely" ||
  spec === "bun:sqlite" ||
  spec === "@livespec/store" ||
  spec === "@livespec/references/server" ||
  spec === "@modelcontextprotocol/sdk" ||
  spec.startsWith("@modelcontextprotocol/sdk/");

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

/** Walks the static relative import graph from the root entry. */
function rootEntryViolations(files: SourceFile[]): string[] {
  const byPath = new Map(files.map((f) => [f.path, f.text]));
  const seen = new Set<string>();
  const out: string[] = [];
  const queue = [ENTRY];
  while (queue.length > 0) {
    const path = queue.pop();
    if (path === undefined) break;
    if (seen.has(path)) continue;
    seen.add(path);
    const text = byPath.get(path);
    if (text === undefined) continue;
    for (const spec of importsOf(stripComments(text))) {
      if (forbiddenInRoot(spec)) out.push(`${path}: root entry reaches ${spec}`);
      else if (isRelative(spec)) queue.push(resolve("/", dirname(path), spec).slice(1));
    }
  }
  return out;
}

export function findMcpViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    if (path.startsWith(DOMAIN)) violations.push(...domainViolations(path, stripComments(text)));
  }
  violations.push(...rootEntryViolations(files));
  return violations;
}

describe("mcp guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findMcpViolations(files)).toEqual([]);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findMcpViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("impure calls in the domain are reported", () => {
    for (const code of ["Date.now()", "crypto.randomUUID()", "Bun.env", "process.env"]) {
      const f = { path: `${DOMAIN}x.ts`, text: `export const t = ${code};` };
      expect(findMcpViolations([f]).some((m) => m.includes(f.path))).toBe(true);
    }
  });

  test("the root entry reaching forbidden modules through relative imports is reported", () => {
    for (const spec of [
      "@livespec/store",
      "@modelcontextprotocol/sdk/server/mcp.js",
      "@livespec/references/server",
      "bun:sqlite",
    ]) {
      const files = [
        { path: ENTRY, text: 'export * from "./server/x.ts";' },
        { path: `${SRC}server/x.ts`, text: `import { x } from "${spec}";` },
      ];
      expect(findMcpViolations(files).some((m) => m.includes(spec))).toBe(true);
    }
  });

  test("the root entry reaching a workflow package is reported", () => {
    for (const spec of [
      "@livespec/shapings/fakes",
      "@livespec/shapings",
      "@livespec/requests",
      "@livespec/inputs",
      "@livespec/session-pool",
      "@livespec/scouts",
      "@livespec/scouts/fakes",
      "@livespec/changes",
      "@livespec/orchestrator",
      "@livespec/durable-docs",
      "@livespec/durable-docs/server",
    ]) {
      const files = [
        { path: ENTRY, text: 'export * from "./tools/x.ts";' },
        { path: `${SRC}tools/x.ts`, text: `import { x } from "${spec}";` },
      ];
      expect(findMcpViolations(files).some((m) => m.includes(spec))).toBe(true);
    }
  });

  test("the root entry may reach the content entry of the durable docs", () => {
    const files = [{ path: ENTRY, text: 'import { x } from "@livespec/durable-docs/content";' }];
    expect(findMcpViolations(files)).toEqual([]);
  });

  test("server and test files may use infrastructure when not reachable from the root", () => {
    const files = [
      { path: ENTRY, text: "export {};" },
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}server/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findMcpViolations(files)).toEqual([]);
  });
});
