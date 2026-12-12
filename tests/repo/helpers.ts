import { Glob } from "bun";
import { resolve } from "node:path";

export const ROOT: string = resolve(import.meta.dir, "../..");

export type PackageJson = {
  name?: string;
  workspaces?: string[];
  packageManager?: string;
  engines?: Record<string, string>;
  scripts?: Record<string, string>;
  imports?: Record<string, string>;
  license?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

export async function readJson<T>(relPath: string): Promise<T> {
  const json: T = await Bun.file(resolve(ROOT, relPath)).json();
  return json;
}

export async function workspaceManifests(): Promise<{ path: string; json: PackageJson }[]> {
  const paths = ["package.json"];
  for (const pattern of ["apps/*/package.json", "packages/*/package.json"]) {
    for await (const path of new Glob(pattern).scan({ cwd: ROOT })) {
      paths.push(path);
    }
  }
  return Promise.all(
    paths.map(async (path) => ({ path, json: await readJson<PackageJson>(path) })),
  );
}

export function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/.*$/gm, "$1");
}
