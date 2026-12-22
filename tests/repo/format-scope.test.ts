import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as v from "valibot";
import { ROOT, readJson } from "./helpers";

const formatConfig = v.object({ ignorePatterns: v.array(v.string()) });

test("format check ignores docs, openspec and the license", async () => {
  const cfg = await readJson(".oxfmtrc.json", formatConfig);
  expect(cfg.ignorePatterns).toContain("docs/**");
  expect(cfg.ignorePatterns).toContain("openspec/**");
  expect(cfg.ignorePatterns).toContain("LICENSE.md");
});

test("format check ignores the remote file fixtures", async () => {
  const cfg = await readJson(".oxfmtrc.json", formatConfig);
  expect(cfg.ignorePatterns).toContain("tests/repo/fixtures/remote-files/**");
});

test("bun fmt honours the ignore scope", async () => {
  const dir = await mkdtemp(join(tmpdir(), "format-scope-"));
  try {
    await Bun.write(join(dir, ".oxfmtrc.json"), Bun.file(join(ROOT, ".oxfmtrc.json")));
    await Bun.write(join(dir, "scripts/a.ts"), "const  a={b:1}\n");
    await Bun.write(join(dir, "notes.md"), "#   T\n*  x\n");
    for (const path of ["docs/a.md", "openspec/a.md", "LICENSE.md"]) {
      await Bun.write(join(dir, path), "#   T\n*  x\n");
    }
    await Bun.write(join(dir, "apps/web/src/A.svelte"), "<div   ></div >\n");
    const proc = Bun.spawn(["bun", "fmt", "--no-script", "--check"], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    expect(code).not.toBe(0);
    expect(out + err).toContain("scripts/a.ts");
    expect(out + err).toContain("notes.md");
    for (const ignored of ["docs/a.md", "openspec/a.md", "LICENSE.md", "A.svelte"]) {
      expect(out + err).not.toContain(ignored);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
