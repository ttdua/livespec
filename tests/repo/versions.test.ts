import { expect, test } from "bun:test";
import { ROOT, isExactVersion, workspaceManifests } from "./helpers";

test("every declared dependency is an exact version", async () => {
  for (const { path, json } of await workspaceManifests()) {
    const deps = { ...json.dependencies, ...json.devDependencies };
    for (const [name, version] of Object.entries(deps)) {
      const ok = isExactVersion(version);
      expect({ path, name, ok }).toEqual({ path, name, ok: true });
    }
  }
});

test("npm aliases need an exact version", () => {
  for (const version of [
    "7.1.2",
    "workspace:*",
    "npm:typescript@7.1.2",
    "npm:@scope/x@1.0.0-rc.1",
  ]) {
    expect({ version, exact: isExactVersion(version) }).toEqual({ version, exact: true });
  }
  for (const version of ["^7.1.2", "npm:typescript@^7.1.2", "npm:typescript", "latest"]) {
    expect({ version, exact: isExactVersion(version) }).toEqual({ version, exact: false });
  }
});

test("no oxc packages", async () => {
  for (const { path, json } of await workspaceManifests()) {
    const declared = Object.keys({ ...json.dependencies, ...json.devDependencies });
    const oxc = declared.filter((name) => ["oxlint", "oxlint-tsgolint", "oxfmt"].includes(name));
    expect({ path, oxc }).toEqual({ path, oxc: [] });
  }
});

test("lockfile pins SvelteKit 3 and Svelte 5", async () => {
  const lock = await Bun.file(`${ROOT}/bun.lock`).text();
  expect(lock).toContain('"@sveltejs/kit@3.');
  expect(lock).toContain('"svelte@5.');
});
