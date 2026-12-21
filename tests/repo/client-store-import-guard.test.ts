import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import { ROOT, stripComments } from "./helpers.ts";

const IMPORT = /\bimport\s+(type\s+)?([^;]*?)\s*from\s*["']@livespec\/projects["']/g;

/** True when `source` value-imports the `@livespec/projects` root (type-only imports are erased). */
function importsProjectsRootValue(source: string): boolean {
  for (const match of stripComments(source).matchAll(IMPORT)) {
    if (match[1] !== undefined) continue;
    const specifiers = (match[2] ?? "").replace(/[{}]/g, "").split(",");
    if (specifiers.some((s) => s.trim() !== "" && !s.trim().startsWith("type "))) return true;
  }
  return false;
}

async function clientFiles(): Promise<string[]> {
  const patterns = [
    "apps/web/src/**/*.svelte",
    "apps/web/src/**/*.svelte.ts",
    "apps/web/src/lib/features/*/{domain,schemas,components,hooks}/**/*.ts",
  ];
  const files = new Set<string>();
  for (const pattern of patterns) {
    for await (const path of new Glob(pattern).scan({ cwd: ROOT })) files.add(path);
  }
  return [...files].toSorted();
}

describe("client graph never reaches the store", () => {
  test("detector flags a value import and allows type-only imports", () => {
    expect(importsProjectsRootValue(`import { A } from "@livespec/projects";`)).toBe(true);
    expect(importsProjectsRootValue(`import { type A, B } from "@livespec/projects";`)).toBe(true);
    expect(importsProjectsRootValue(`import type { A } from "@livespec/projects";`)).toBe(false);
    expect(importsProjectsRootValue(`import { type A } from "@livespec/projects";`)).toBe(false);
    expect(importsProjectsRootValue(`import { A } from "@livespec/projects/retention";`)).toBe(
      false,
    );
  });

  test("client-reachable web files do not value-import the @livespec/projects root", async () => {
    const offenders: string[] = [];
    for (const path of await clientFiles()) {
      if (importsProjectsRootValue(await Bun.file(`${ROOT}/${path}`).text())) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
