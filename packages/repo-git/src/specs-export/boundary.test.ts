import { expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
const FORBIDDEN = "@livespec/durable-docs";
const PACKAGE = join(import.meta.dir, "../..");

test("package does not depend on durable docs", async () => {
  const manifest = await Bun.file(join(PACKAGE, "package.json")).json();
  for (const field of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    expect(Object.keys(manifest[field] ?? {})).not.toContain(FORBIDDEN);
  }
});

test("sources do not import durable docs", async () => {
  const files = [...new Glob("{src,test}/**/*.ts").scanSync(PACKAGE)];
  expect(files.length).toBeGreaterThan(10);
  for (const file of files) {
    const text = await Bun.file(join(PACKAGE, file)).text();
    for (const m of text.matchAll(IMPORT)) expect(`${file}: ${m[1]}`).not.toContain(FORBIDDEN);
  }
});
