import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "./helpers";

const WEB = join(ROOT, "apps/web");
// Under `.svelte-kit`, so no other test reads the broken files and `/private/tmp` symlinks stay out.
const PARENT = join(WEB, ".svelte-kit");
const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

/** Runs the web app's check configuration on `files`; returns the output and exit code. */
async function webCheck(files: Record<string, string>): Promise<{ out: string; code: number }> {
  await mkdir(PARENT, { recursive: true });
  const dir = await mkdtemp(join(PARENT, "typecheck-fixture-"));
  dirs.push(dir);
  // Extends the real check config, so dropping its exclude of the lint shim fails the test.
  const tsconfig = {
    extends: "../../tsconfig.check.json",
    include: ["./**/*", "../../src/svelte-shim.d.ts"],
    contentMappers: [{ package: "@sveltejs/ts-content-mapper", include: ["./**/*"] }],
  };
  await Bun.write(join(dir, "tsconfig.json"), JSON.stringify(tsconfig));
  for (const [name, source] of Object.entries(files)) {
    await Bun.write(join(dir, name), source);
  }
  const proc = Bun.spawn(
    [
      "bunx",
      "--no-install",
      "svelte-check",
      "--workspace",
      dir,
      "--tsconfig",
      join(dir, "tsconfig.json"),
      "--tsgo",
      "--fail-on-warnings",
      "--output",
      "machine",
    ],
    { cwd: WEB, stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { out: stdout + stderr, code };
}

test("the web check reports component and import errors on TypeScript 7.1", async () => {
  const { out, code } = await webCheck({
    "Broken.svelte": `<script lang="ts">\n  const n: number = "x";\n</script>\n\n<img src="a.png">\n{n}\n`,
    "uses.ts": `import X from "./NoSuch.svelte";\n\nconst xs: string[] = [];\nexport const first: string = xs[0];\nexport { X };\n`,
  });

  expect(code).not.toBe(0);
  expect(out).toContain("TypeScript 7.1");
  const lineWith = (text: string) => out.split("\n").find((line) => line.includes(text));
  expect(lineWith("Type 'string' is not assignable to type 'number'.")).toContain("Broken.svelte");
  expect(lineWith("a11y_missing_attribute")).toContain("Broken.svelte");
  expect(out).toContain("NoSuch.svelte");
  expect(out).toContain("Type 'string | undefined' is not assignable to type 'string'.");
});
