import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ROOT, stripComments } from "./helpers.ts";

type SourceFile = { path: string; text: string };

const EXEMPT = ["packages/config/src/", "packages/adapter-bun/"];

const ENV_PATTERNS = [
  /\bprocess\.env\b/,
  /\bBun\.env\b/,
  /\bprocess\.argv\b/,
  /\bBun\.argv\b/,
  /\bimport\.meta\.env\b/,
  /["']\$env\/[^"']+["']/,
];

export function findEnvReads(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const { path, text } of files) {
    if (EXEMPT.some((dir) => path.startsWith(dir))) continue;
    const code = stripComments(text);
    for (const re of ENV_PATTERNS) {
      if (re.test(code)) {
        violations.push(`${path}: reads ${describeRead(re)}`);
        break;
      }
    }
  }
  return violations;
}

function describeRead(re: RegExp): string {
  if (re.source.startsWith("[\"']")) return "$env module";
  return re.source.replace(/\\b/g, "").replace(/\\\./g, ".");
}

async function loadSources(): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for (const pattern of ["apps/*/src/**/*.{ts,js,svelte}", "packages/*/src/**/*.{ts,js}"]) {
    for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
      if (path.endsWith(".test.ts")) continue;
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
  ])("reports %s", (name, text) => {
    expect(findEnvReads(f(text))).toEqual([`apps/web/src/x.ts: reads ${name}`]);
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
