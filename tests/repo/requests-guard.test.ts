import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/requests/src/";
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

export function findRequestsViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(DOMAIN) || isTest(path)) continue;
    violations.push(...domainViolations(path, stripComments(text)));
  }
  return violations;
}

const USER_ENTRY_ALLOWED = [
  /^packages\/requests\//,
  /^apps\/web\/src\/lib\/features\/[^/]+\/remote\//,
  /^apps\/web\/src\/lib\/features\/[^/]+\/server\//,
  /^apps\/web\/src\/lib\/server\/composition\//,
];

const USER_PATH = /(^|\/)requests\/src\/user(\/|$)/;
const isUserEntry = (spec: string) => spec === "@livespec/requests/user" || USER_PATH.test(spec);

/** Files outside the allowed places that import the user answer entry. */
export function findUserEntryImports(files: SourceFile[]): string[] {
  return files
    .filter(({ path }) => !USER_ENTRY_ALLOWED.some((re) => re.test(path)))
    .filter(({ text }) => importsOf(stripComments(text)).some(isUserEntry))
    .map(({ path }) => path);
}

describe("requests guard: domain purity", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findRequestsViolations(files)).toEqual([]);
  });

  test("a domain import of references/server is reported", () => {
    const f = {
      path: `${DOMAIN}x.ts`,
      text: 'import type { ItemSource } from "@livespec/references/server";',
    };
    expect(findRequestsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("a domain import of valibot is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import * as v from "valibot";' };
    expect(findRequestsViolations([f]).some((m) => m.includes("valibot"))).toBe(true);
  });

  test("a domain import of kysely is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: 'import { sql } from "kysely";' };
    expect(findRequestsViolations([f]).length).toBe(1);
  });

  test("impure calls in the domain are reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findRequestsViolations([f]).length).toBe(1);
  });

  test("tests and non-domain files may use infrastructure", () => {
    const files = [
      { path: `${DOMAIN}x.test.ts`, text: "Date.now(); process.env;" },
      { path: `${SRC}store/x.ts`, text: 'import { sql } from "kysely"; Date.now();' },
    ];
    expect(findRequestsViolations(files)).toEqual([]);
  });
});

describe("requests guard: only the user entry answers", () => {
  test("a package specifier import in mcp is reported", () => {
    const f = {
      path: "packages/mcp/src/x.ts",
      text: 'import { createUserAnswers } from "@livespec/requests/user";',
    };
    expect(findUserEntryImports([f])).toEqual([f.path]);
  });

  test("a relative path into requests/src/user is reported", () => {
    const f = {
      path: "packages/session-pool/src/x.ts",
      text: 'import { a } from "../../requests/src/user/answers.ts";',
    };
    expect(findUserEntryImports([f])).toEqual([f.path]);
  });

  test("a sibling path such as requests/src/users is not reported", () => {
    const f = {
      path: "packages/a/src/x.ts",
      text: 'import { a } from "../../requests/src/users/x.ts";',
    };
    expect(findUserEntryImports([f])).toEqual([]);
  });

  test("dynamic import and re-export are reported", () => {
    const files = [
      { path: "packages/a/src/x.ts", text: 'const m = await import("@livespec/requests/user");' },
      { path: "packages/b/src/x.ts", text: 'export * from "@livespec/requests/user";' },
    ];
    expect(findUserEntryImports(files)).toEqual(files.map((f) => f.path));
  });

  test("allowed places and the package itself are not reported", () => {
    const text = 'import { a } from "@livespec/requests/user";';
    const files = [
      "packages/requests/src/x.ts",
      "apps/web/src/lib/features/dialogs/remote/a.remote.ts",
      "apps/web/src/lib/features/dialogs/server/a.ts",
      "apps/web/src/lib/server/composition/wire.ts",
    ].map((path) => ({ path, text }));
    expect(findUserEntryImports(files)).toEqual([]);
  });

  test("a web component outside the allowed folders is reported", () => {
    const f = {
      path: "apps/web/src/lib/features/dialogs/ui/A.svelte",
      text: 'import x from "@livespec/requests/user";',
    };
    expect(findUserEntryImports([f])).toEqual([f.path]);
  });

  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for (const pattern of ["packages/*/src/**/*.ts", "apps/web/src/**/*.{ts,svelte}"]) {
      for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
        files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
      }
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findUserEntryImports(files)).toEqual([]);
  });
});
