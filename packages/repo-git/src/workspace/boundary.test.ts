import { expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";

test("workspace does not import git-cli", async () => {
  const dir = import.meta.dir;
  const files = [...new Glob("**/*.ts").scanSync(dir)];
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    const text = await Bun.file(join(dir, file)).text();
    const specifiers = [...text.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1] ?? "");
    for (const s of specifiers) expect(`${file}: ${s}`).not.toContain("git-cli");
  }
});
