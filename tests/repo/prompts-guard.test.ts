import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const SRC = "packages/prompts/src/";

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
  { re: /\b(readFile|writeFile|readFileSync|writeFileSync)\b/, label: "file access" },
];

const isTest = (path: string) => path.endsWith(".test.ts");
const allowedImport = (spec: string) =>
  spec === "@livespec/contracts" ||
  spec === "@livespec/packs" ||
  spec === "@livespec/skills" ||
  spec.startsWith("./") ||
  spec.startsWith("../");

function violations(path: string, code: string): string[] {
  const out: string[] = [];
  for (const re of IMPORT_PATTERNS) {
    for (const m of code.matchAll(re)) {
      const spec = m[1] ?? "";
      if (!allowedImport(spec)) out.push(`${path}: imports ${spec}`);
    }
  }
  for (const { re, label } of IMPURE) {
    if (re.test(code)) out.push(`${path}: uses ${label}`);
  }
  return out;
}

export function findPromptsViolations(files: SourceFile[]): string[] {
  const out: string[] = [];
  for (const { path, text } of files) {
    if (!path.startsWith(SRC) || isTest(path)) continue;
    out.push(...violations(path, stripComments(text)));
  }
  return out;
}

describe("prompts guard", () => {
  test("invariant holds on the repository", async () => {
    const files: SourceFile[] = [];
    for await (const path of new Glob(`${SRC}**/*.ts`).scan({ cwd: ROOT })) {
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
    expect(files.length).toBeGreaterThan(0);
    expect(findPromptsViolations(files)).toEqual([]);
  });

  test("an import of node:fs is reported", () => {
    const f = { path: `${SRC}x.ts`, text: 'import { readFileSync } from "node:fs";' };
    expect(findPromptsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("impure calls are reported", () => {
    const f = { path: `${SRC}x.ts`, text: "export const t = Math.random();" };
    expect(findPromptsViolations([f]).some((m) => m.includes(f.path))).toBe(true);
  });

  test("tests may use infrastructure, pack and skill packages are allowed", () => {
    const files = [
      { path: `${SRC}x.test.ts`, text: 'import { x } from "node:fs"; Date.now();' },
      { path: `${SRC}y.ts`, text: 'import { parseSkill } from "@livespec/skills";' },
    ];
    expect(findPromptsViolations(files)).toEqual([]);
  });
});
