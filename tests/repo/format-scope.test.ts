import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers";

const UNFORMATTED_MARKDOWN = "#   T\n*  x\n";
const UNFORMATTED_SCRIPT = "const  a={b:1}\n";
const UNFORMATTED_COMPONENT = "<div   ></div >\n";
const UNFORMATTED_JSON = '{"a":1,   "b" :2}\n';

const CHECKED: Readonly<Record<string, string>> = {
  "scripts/a.ts": UNFORMATTED_SCRIPT,
  "notes.md": UNFORMATTED_MARKDOWN,
  "apps/web/src/A.svelte": UNFORMATTED_COMPONENT,
  "data.json": UNFORMATTED_JSON,
};
const VENDORED: Readonly<Record<string, string>> = {
  "packages/adapter-bun/src/a.js": UNFORMATTED_SCRIPT,
  "packages/packs/bundled/x/SKILL.md": UNFORMATTED_MARKDOWN,
};
const IGNORED: Readonly<Record<string, string>> = {
  ...VENDORED,
  "docs/a.md": UNFORMATTED_MARKDOWN,
  "openspec/a.md": UNFORMATTED_MARKDOWN,
  "LICENSE.md": UNFORMATTED_MARKDOWN,
};

async function format(cwd: string, ...args: string[]): Promise<{ output: string; code: number }> {
  const proc = Bun.spawn(["bun", "fmt", "--no-script", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { output: out + err, code };
}

test("bun fmt covers components and leaves excluded files alone", async () => {
  const dir = await mkdtemp(join(tmpdir(), "format-scope-"));
  try {
    await Bun.write(join(dir, "bunfig.toml"), Bun.file(join(ROOT, "bunfig.toml")));
    for (const [path, content] of Object.entries({ ...CHECKED, ...IGNORED })) {
      await Bun.write(join(dir, path), content);
    }

    const before = await format(dir, "--check");

    expect(before.code).not.toBe(0);
    for (const path of Object.keys(CHECKED)) expect(before.output).toContain(path);
    for (const path of Object.keys(IGNORED)) expect(before.output).not.toContain(path);

    expect((await format(dir)).code).toBe(0);

    expect(await Bun.file(join(dir, "apps/web/src/A.svelte")).text()).not.toBe(
      UNFORMATTED_COMPONENT,
    );
    for (const [path, content] of Object.entries(VENDORED)) {
      expect(await Bun.file(join(dir, path)).text()).toBe(content);
    }
    expect((await format(dir, "--check")).code).toBe(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
