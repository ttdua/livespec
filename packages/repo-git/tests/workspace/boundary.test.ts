import { expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

test("workspace does not import git-cli", async () => {
  const dir = join(import.meta.dir, "../../src/workspace");
  const files = [...new Glob("**/*.ts").scanSync(dir)];
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    const text = await Bun.file(join(dir, file)).text();
    for (const m of text.matchAll(IMPORT)) expect(`${file}: ${m[1]}`).not.toContain("git-cli");
  }
});

test("boundary pattern sees bare and dynamic imports", () => {
  const sample = ['import "a-x";', 'await import("b");', 'import y from "c";'].join(" ");
  const specs = [...sample.matchAll(IMPORT)];
  expect(specs.map((m) => m[1])).toEqual(["a-x", "b", "c"]);
});
