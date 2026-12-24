import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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

test("of durable docs, client code may import only the references entry", () => {
  const dir = mkdtempSync(join(tmpdir(), "client-imports-"));
  const entry = join(dir, "entry.ts");
  const specifiers = ["", "/references", "/server"].map((sub) => `@livespec/durable-docs${sub}`);
  try {
    writeFileSync(entry, specifiers.map((s) => `import "${s}";`).join("\n"));
    expect(clientViolations([entry])).toEqual([
      `${entry} imports @livespec/durable-docs`,
      `${entry} imports @livespec/durable-docs/server`,
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the specs client modules reach no server-only code", () => {
  const entries = clientEntries();
  expect(entries.length).toBeGreaterThan(10);
  expect(clientViolations(entries)).toEqual([]);
});
