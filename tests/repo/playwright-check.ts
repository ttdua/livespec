import type { PackageJson } from "./helpers";

/** `<path>: <name>` for every Playwright package that a manifest declares. */
export function playwrightDependencies(
  manifests: readonly { path: string; json: PackageJson }[],
): string[] {
  return manifests.flatMap(({ path, json }) =>
    Object.keys({
      ...json.dependencies,
      ...json.devDependencies,
      ...json.peerDependencies,
      ...json.optionalDependencies,
    })
      .filter((name) => name === "playwright" || name === "@playwright/test")
      .map((name) => `${path}: ${name}`),
  );
}

/** Whether `source` imports or requires `@playwright/test` or a subpath of it. */
export function importsPlaywrightTest(source: string): boolean {
  return /(?:\bfrom|\bimport\s*\(?|\brequire\s*\()\s*["']@playwright\/test(?:\/[^"']*)?["']/.test(
    source,
  );
}
