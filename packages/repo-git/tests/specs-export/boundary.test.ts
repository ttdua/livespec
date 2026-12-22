import { expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";
import * as v from "valibot";

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
const FORBIDDEN = "@livespec/durable-docs";
const MANIFEST = v.object({
  dependencies: v.optional(v.record(v.string(), v.string())),
  devDependencies: v.optional(v.record(v.string(), v.string())),
  peerDependencies: v.optional(v.record(v.string(), v.string())),
  optionalDependencies: v.optional(v.record(v.string(), v.string())),
});
const PACKAGE = join(import.meta.dir, "../..");

test("package does not depend on durable docs", async () => {
  const manifest = v.parse(MANIFEST, await Bun.file(join(PACKAGE, "package.json")).json());
  for (const dependencies of Object.values(manifest)) {
    expect(Object.keys(dependencies ?? {})).not.toContain(FORBIDDEN);
  }
});

test("sources do not import durable docs", async () => {
  const files = [...new Glob("{src,tests}/**/*.ts").scanSync(PACKAGE)];
  expect(files.length).toBeGreaterThan(10);
  for (const file of files) {
    const text = await Bun.file(join(PACKAGE, file)).text();
    for (const m of text.matchAll(IMPORT)) expect(`${file}: ${m[1]}`).not.toContain(FORBIDDEN);
  }
});
