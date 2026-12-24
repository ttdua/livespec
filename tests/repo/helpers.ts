import { Glob } from "bun";
import { resolve } from "node:path";
import * as v from "valibot";

export const ROOT: string = resolve(import.meta.dir, "../..");

const stringRecord = v.record(v.string(), v.string());

export const packageJson = v.object({
  name: v.optional(v.string()),
  workspaces: v.optional(v.array(v.string())),
  packageManager: v.optional(v.string()),
  engines: v.optional(stringRecord),
  scripts: v.optional(stringRecord),
  imports: v.optional(stringRecord),
  license: v.optional(v.string()),
  dependencies: v.optional(stringRecord),
  devDependencies: v.optional(stringRecord),
  peerDependencies: v.optional(stringRecord),
  optionalDependencies: v.optional(stringRecord),
});
export type PackageJson = v.InferOutput<typeof packageJson>;

/** Reads a JSON file, failing with its path when the content does not match `schema`. */
export async function readJsonFile<const S extends v.GenericSchema>(
  file: string,
  schema: S,
): Promise<v.InferOutput<S>> {
  const raw: unknown = await Bun.file(file).json();
  const result = v.safeParse(schema, raw);
  if (!result.success) {
    throw new Error(`${file}: ${v.summarize(result.issues)}`);
  }
  return result.output;
}

/** `readJsonFile` for a path relative to the repository root. */
export function readJson<const S extends v.GenericSchema>(
  relPath: string,
  schema: S,
): Promise<v.InferOutput<S>> {
  return readJsonFile(resolve(ROOT, relPath), schema);
}

export async function workspaceManifests(): Promise<{ path: string; json: PackageJson }[]> {
  const paths = [
    "package.json",
    ...(await repoFiles(["apps/*/package.json", "packages/*/package.json"])),
  ];
  return Promise.all(
    paths.map(async (path) => ({ path, json: await readJson(path, packageJson) })),
  );
}

/**
 * Repository paths matching `patterns`, sorted and unique, without `node_modules/`.
 * Each pattern is checked on its own, so a dead pattern fails instead of hiding behind live ones.
 */
export async function repoFiles(patterns: readonly string[]): Promise<string[]> {
  const files = new Set<string>();
  for (const pattern of patterns) {
    let matched = 0;
    for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
      if (path.includes("node_modules/")) continue;
      matched++;
      files.add(path);
    }
    if (matched === 0) throw new Error(`no file matches ${pattern}`);
  }
  return [...files].toSorted();
}

export function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/.*$/gm, "$1");
}

/** An exact version, a `workspace:` reference, or an npm alias (`npm:<name>@<version>`) of an exact version. */
export function isExactVersion(version: string): boolean {
  return /^(workspace:.*|(npm:(@[^/@]+\/)?[^/@]+@)?\d+\.\d+\.\d+(-[\w.]+)?)$/.test(version);
}
