import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";
import { clientViolations, runtimeSpecifiers } from "../support/client-imports.ts";

const SPECS = resolve("apps/web/src/lib/features/specs");

function clientEntries(): string[] {
  const patterns = ["hooks/*.ts", "components/*.svelte", "schemas/*.ts", "kinds.ts"];
  return patterns.flatMap((p) => [...new Glob(p).scanSync({ cwd: SPECS, absolute: true })]);
}

describe("runtimeSpecifiers", () => {
  test("ignores type-only imports, keeps side-effect and dynamic ones", () => {
    const source = [
      'import type { A } from "a";',
      'import { type B, type C } from "b";',
      'import { type D, e } from "c";',
      'export type { F } from "f";',
      'import "side";',
      'const x = import("dyn");',
    ].join("\n");
    expect(runtimeSpecifiers(source)).toEqual(["c", "side", "dyn"]);
  });
});

test("the specs client modules reach no server-only code", () => {
  const entries = clientEntries();
  expect(entries.length).toBeGreaterThan(10);
  expect(clientViolations(entries)).toEqual([]);
});
