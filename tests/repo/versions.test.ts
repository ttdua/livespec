import { expect, test } from "bun:test";
import { ROOT, workspaceManifests } from "./helpers";

const EXACT = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

test("every declared dependency is an exact version", async () => {
  for (const { path, json } of await workspaceManifests()) {
    const deps = { ...json.dependencies, ...json.devDependencies };
    for (const [name, version] of Object.entries(deps)) {
      const ok = version.startsWith("workspace:") || EXACT.test(version);
      expect({ path, name, ok }).toEqual({ path, name, ok: true });
    }
  }
});

test("lockfile pins SvelteKit 3 and Svelte 5", async () => {
  const lock = await Bun.file(`${ROOT}/bun.lock`).text();
  expect(lock).toContain('"@sveltejs/kit@3.');
  expect(lock).toContain('"svelte@5.');
});
