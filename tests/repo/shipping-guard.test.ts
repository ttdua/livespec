import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, repoFiles, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const PKG = "packages/shipping/";
const SRC = `${PKG}src/`;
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

const ALLOWED_PACKAGES = ["@livespec/contracts", "@livespec/store", "@livespec/shipping"];

const isTest = (path: string) => path.endsWith(".test.ts");
const allowedDomainImport = (spec: string) =>
  spec === "@livespec/contracts" || spec.startsWith("./");
const isForbiddenPackage = (spec: string) =>
  spec.startsWith("@livespec/") &&
  !ALLOWED_PACKAGES.some((name) => spec === name || spec.startsWith(`${name}/`));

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

export function findShippingViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(PKG)) continue;
    const code = stripComments(text);
    violations.push(...packageViolations(path, code));
    if (path.startsWith(DOMAIN) && !isTest(path)) violations.push(...domainViolations(path, code));
  }
  return violations;
}

describe("shipping guard", () => {
  test("Domain stays pure", async () => {
    const files: SourceFile[] = [];
    for (const path of await repoFiles([`${PKG}src/**/*.ts`, `${PKG}tests/**/*.ts`])) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(findShippingViolations(files)).toEqual([]);
  });

  test.each(["valibot", "kysely", "node:crypto", "../server/ports.ts"])(
    "a domain import of %s is reported",
    (spec) => {
      const f = { path: `${DOMAIN}x.ts`, text: `import { a } from "${spec}";` };
      expect(findShippingViolations([f]).length).toBe(1);
    },
  );

  test.each([
    "Date.now()",
    "new Date()",
    "Math.random()",
    "crypto.randomUUID()",
    "Bun.file",
    "process.env",
  ])("impure %s in the domain is reported", (code) => {
    const f = { path: `${DOMAIN}x.ts`, text: `export const t = ${code};` };
    expect(findShippingViolations([f]).length).toBe(1);
  });

  test.each(["@livespec/changes", "@livespec/forge", "@livespec/reviews/fakes"])(
    "import of %s anywhere in the package is reported",
    (name) => {
      const f = { path: `${SRC}server/x.ts`, text: `import { a } from "${name}";` };
      expect(findShippingViolations([f]).length).toBe(1);
    },
  );

  test("tests, non-domain files and the allowed packages are accepted", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${DOMAIN}y.ts`, text: 'import type { A } from "@livespec/contracts";' },
      { path: `${SRC}server/x.ts`, text: 'import { a } from "@livespec/store"; Date.now();' },
    ];
    expect(findShippingViolations(files)).toEqual([]);
  });
});
