import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const HOOK = resolve("apps/web/src/lib/features/specs/hooks/use-glossary-search.svelte.ts");

/** Runtime (non-type) import specifiers of a source file. */
function runtimeImports(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const found = [...source.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gms)];
  return found.map((m) => m[1] ?? "");
}

/** Every bare package a client module reaches through relative runtime imports. */
function packagesReached(file: string, seen = new Set<string>()): Set<string> {
  const packages = new Set<string>();
  if (seen.has(file)) return packages;
  seen.add(file);
  for (const spec of runtimeImports(file)) {
    if (spec.startsWith(".")) {
      for (const p of packagesReached(resolve(dirname(file), spec), seen)) packages.add(p);
    } else packages.add(spec);
  }
  return packages;
}

test("the glossary search hook reaches no server-only package", () => {
  expect([...packagesReached(HOOK)].filter((p) => p.startsWith("@livespec/"))).toEqual([]);
});
