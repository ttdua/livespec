import { expect, test } from "bun:test";
import { ROOT, repoFiles, stripComments } from "../../repo/helpers.ts";

const ALLOWED = ["@livespec/contracts", "@livespec/projects/retention"];
const IMPORT =
  /\b(?:import|export)\s+(?!type\b)(?:[^;"']*?\sfrom\s*)?["'](@livespec\/[^"']+)["']|\bimport\s*\(\s*["'](@livespec\/[^"']+)["']/g;

/** The `@livespec` packages `source` imports a value from, beyond the ones a browser may load. */
function forbiddenImports(source: string): string[] {
  return [...stripComments(source).matchAll(IMPORT)]
    .map((match) => match[1] ?? match[2] ?? "")
    .filter((name) => !ALLOWED.includes(name));
}

test("the detector flags value imports and allows type and browser-safe ones", () => {
  expect(forbiddenImports(`import { a } from "@livespec/model-pools";`)).toHaveLength(1);
  expect(forbiddenImports(`import "@livespec/store";`)).toHaveLength(1);
  expect(forbiddenImports(`export { a } from "@livespec/session-pool";`)).toHaveLength(1);
  expect(forbiddenImports(`await import("@livespec/decider");`)).toHaveLength(1);
  expect(forbiddenImports(`import type { A } from "@livespec/model-pools";`)).toEqual([]);
  expect(forbiddenImports(`export type { A } from "@livespec/model-pools";`)).toEqual([]);
  expect(forbiddenImports(`import { a } from "@livespec/contracts";`)).toEqual([]);
  expect(forbiddenImports(`import { a } from "@livespec/projects/retention";`)).toEqual([]);
});

test("client code of the settings feature imports no server package", async () => {
  const files = await repoFiles([
    "apps/web/src/lib/features/settings/{domain,schemas,hooks}/**/*.ts",
    "apps/web/src/lib/features/settings/components/**/*.svelte",
  ]);
  const offenders: string[] = [];
  for (const path of files) {
    const found = forbiddenImports(await Bun.file(`${ROOT}/${path}`).text());
    offenders.push(...found.map((name) => `${path}: ${name}`));
  }
  expect(offenders).toEqual([]);
});
