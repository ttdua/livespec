import { basename, dirname, join } from "node:path";
import { lintAttributes, productionModules, testModules } from "../rust-attributes.ts";
import type { Project } from "./project.ts";
import type { Finding } from "./registry.ts";

/** A Rust file: its path relative to the root and its text. */
type RustFile = { readonly path: string; readonly source: string };

/** The folder that holds the out-of-line modules of the Rust file `path`. */
export function moduleFolder(path: string): string {
  const folder = dirname(path);
  const name = basename(path, ".rs");
  const isRoot = ["main", "lib", "mod"].includes(name) || /(?:^|\/)src\/bin$/.test(folder);
  return isRoot ? folder : join(folder, name);
}

/** A module file's path without `.rs`, with `/mod.rs` folded into its folder. */
function moduleKey(path: string): string {
  return path.replace(/\/mod\.rs$/, "").replace(/\.rs$/, "");
}

/**
 * Predicate for the test files among `files`. A module declared as test and not as production
 * makes its file test code; a production declaration of the same module, a `path` attribute or a
 * declaration inside a block keeps it production, so the check can report too much but never skip.
 */
export function testFileOf(files: readonly RustFile[]): (path: string) => boolean {
  const tests = new Set<string>();
  const productions = new Set<string>();
  const nestedNames = new Set<string>();
  for (const { path, source } of files) {
    for (const name of testModules(source)) tests.add(join(moduleFolder(path), name));
    const modules = productionModules(source);
    for (const name of modules.names) productions.add(join(moduleFolder(path), name));
    for (const { value, nested } of modules.paths) {
      const key = moduleKey(join(dirname(path), value));
      if (nested) nestedNames.add(basename(key));
      else productions.add(key);
    }
  }
  const testKeys = [...tests].filter(
    (key) => !productions.has(key) && !nestedNames.has(basename(key)),
  );
  return (path) => testKeys.some((key) => path === `${key}.rs` || path.startsWith(`${key}/`));
}

/** Lint attributes in the production Rust files of `project`. */
export function rustFindings(project: Project): readonly Finding[] {
  const files = project.production
    .filter((path) => path.endsWith(".rs"))
    .map((path) => ({ path, source: project.read(path) }));
  const isTest = testFileOf(files);
  return files
    .filter(({ path }) => !isTest(path))
    .flatMap(({ path, source }) =>
      lintAttributes(source).map(({ line, item, refusal }) => ({
        file: path,
        line,
        content: item,
        ...(refusal === undefined ? {} : { refusal }),
      })),
    );
}
