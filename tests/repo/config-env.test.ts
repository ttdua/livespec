import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const EXEMPT = [
  "packages/config/src/",
  "packages/adapter-bun/",
  "packages/repo-git/src/git-cli/runner.ts",
];

type Pattern = { re: RegExp; label: string };

// String literals are not stripped, so a false positive is possible and deliberate.
const ENV_PATTERNS: Pattern[] = [
  { re: /\bprocess\.env\b/, label: "process.env" },
  { re: /\bBun\.env\b/, label: "Bun.env" },
  { re: /\bprocess\.argv\b/, label: "process.argv" },
  { re: /\bBun\.argv\b/, label: "Bun.argv" },
  { re: /\bprocess\[\s*["'](env|argv)["']\s*\]/, label: "process bracket access" },
  { re: /\{[^}]*\b(env|argv)\b[^}]*\}\s*=\s*process\b/, label: "process destructuring" },
  { re: /["']node:process["']/, label: "node:process" },
  { re: /\bimport\.meta\.env\b/, label: "import.meta.env" },
  { re: /["']\$env\/[^"']+["']/, label: "$env module" },
];

export function findEnvReads(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (EXEMPT.some((dir) => path.startsWith(dir))) continue;
    const code = stripComments(text);
    const hit = ENV_PATTERNS.find(({ re }) => re.test(code));
    if (hit) violations.push(`${path}: reads ${hit.label}`);
  }
  return violations;
}

async function loadSources(): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for (const pattern of ["apps/*/src/**/*.{ts,js,svelte}", "packages/*/src/**/*.{ts,js}"]) {
    for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
      if (/\.(test|spec)\.[jt]s$/.test(path)) continue;
      files.push({ path, text: await Bun.file(resolve(ROOT, path)).text() });
    }
  }
  return files;
}

describe("config env invariant", () => {
  test("Invariant holds on the repository", async () => {
    const files = await loadSources();
    expect(files.length).toBeGreaterThan(0);
    expect(findEnvReads(files)).toEqual([]);
  });
});

describe("findEnvReads", () => {
  const f = (text: string, path = "apps/web/src/x.ts") => [{ path, text }];

  test("A violation is reported", () => {
    expect(findEnvReads(f("const a = process.env.X;"))).toEqual([
      "apps/web/src/x.ts: reads process.env",
    ]);
  });

  test.each([
    ["Bun.env", "const a = Bun.env.X;"],
    ["process.argv", "const a = process.argv;"],
    ["Bun.argv", "const a = Bun.argv;"],
    ["import.meta.env", "const a = import.meta.env.X;"],
    ["$env module", 'import { env } from "$env/dynamic/private";'],
    ["process bracket access", 'const a = process["env"];'],
    ["process bracket access", "const a = process['argv'];"],
    ["process destructuring", "const { env } = process;"],
    ["process destructuring", "const { argv } = process;"],
    ["node:process", 'import { env } from "node:process";'],
    ["node:process", 'import process from "node:process";'],
    ["node:process", 'const p = require("node:process");'],
  ])("reports %s", (name, text) => {
    expect(findEnvReads(f(text))).toEqual([`apps/web/src/x.ts: reads ${name}`]);
  });

  test("process.exit, process.on and process.pid are not reads", () => {
    const text = "process.exit(1); process.on('SIGTERM', f); const a = process.pid;";
    expect(findEnvReads(f(text))).toEqual([]);
  });

  test("ignores comment-only mentions", () => {
    expect(findEnvReads(f("// process.env\n/* Bun.argv */"))).toEqual([]);
  });

  test("exempts the config and adapter-bun packages", () => {
    const text = "process.env; process.argv;";
    expect(findEnvReads(f(text, "packages/config/src/read.ts"))).toEqual([]);
    expect(findEnvReads(f(text, "packages/adapter-bun/src/x.ts"))).toEqual([]);
  });
});
