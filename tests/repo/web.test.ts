import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { ROOT, readJson, type PackageJson } from "./helpers";

test("web app is configured in vite.config.ts only", () => {
  expect(existsSync(`${ROOT}/apps/web/vite.config.ts`)).toBe(true);
  expect(existsSync(`${ROOT}/apps/web/svelte.config.js`)).toBe(false);
  expect(existsSync(`${ROOT}/apps/web/svelte.config.ts`)).toBe(false);
});

test("vite config enables runes, async and remote functions", async () => {
  const text = await Bun.file(`${ROOT}/apps/web/vite.config.ts`).text();
  expect(text).toContain("runes: true");
  expect(text).toContain("async: true");
  expect(text).toContain("remoteFunctions: true");
});

test("#lib resolves through package imports", async () => {
  const pkg = await readJson<PackageJson>("apps/web/package.json");
  expect(pkg.imports).toEqual({
    "#lib": "./src/lib/index.ts",
    "#lib/*": "./src/lib/*",
    "#dev-extensions": "./src/dev/none.ts",
    "#dev-adapters": "./src/dev/adapters-none.server.ts",
  });
});

test("apps/web/src never imports $lib", async () => {
  const glob = new Bun.Glob("apps/web/src/**/*.{ts,svelte}");
  const offenders: string[] = [];
  for await (const file of glob.scan({ cwd: ROOT })) {
    const text = await Bun.file(`${ROOT}/${file}`).text();
    if (/from ["']\$lib/.test(text)) offenders.push(file);
  }
  expect(offenders).toEqual([]);
});
