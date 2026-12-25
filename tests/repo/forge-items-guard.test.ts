import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/forge-items/src/";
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

const allowedDomainImport = (spec: string) =>
  spec === "@livespec/contracts" || spec === "@livespec/references" || spec.startsWith("./");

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

const findViolations = (files: SourceFile[]): string[] =>
  files
    .filter(({ path }) => path.startsWith(DOMAIN))
    .flatMap(({ path, text }) => domainViolations(path, stripComments(text)));

describe("forge-items guard", () => {
  test("Domain stays pure", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${DOMAIN}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findViolations(files)).toEqual([]);
  });

  test("a domain import of storage is reported", () => {
    for (const spec of ["kysely", "@livespec/store", "../store/schema.ts"]) {
      const f = { path: `${DOMAIN}x.ts`, text: `import { x } from "${spec}";` };
      expect(findViolations([f])).toEqual([`${f.path}: domain imports ${spec}`]);
    }
  });

  test("a clock read in the domain is reported", () => {
    const f = { path: `${DOMAIN}x.ts`, text: "export const t = Date.now();" };
    expect(findViolations([f])).toEqual([`${f.path}: domain uses Date.now()`]);
  });
});
