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

/** The module declarations one file makes outside its test code. */
type DeclaringFile = {
  readonly path: string;
  readonly modules: ReturnType<typeof productionModules>;
};

/**
 * Predicate for the test files, given the keys of the test declarations and the files whose other
 * declarations count as production ones.
 */
function judge(
  tests: readonly string[],
  declaring: readonly DeclaringFile[],
): (path: string) => boolean {
  const productions: string[] = [];
  const nestedNames = new Set<string>();
  for (const { path, modules } of declaring) {
    const folder = moduleFolder(path);
    for (const { value, nested } of modules.names) {
      if (nested) nestedNames.add(value);
      else productions.push(join(folder, value));
    }
    for (const { value, nested } of modules.paths) {
      const key = moduleKey(join(dirname(path), value));
      if (nested) nestedNames.add(basename(key));
      else productions.push(key);
    }
  }
  const candidates = [
    ...productions.map((key) => ({ key, test: false })),
    ...tests.filter((key) => !nestedNames.has(basename(key))).map((key) => ({ key, test: true })),
  ].toSorted((a, b) => b.key.length - a.key.length || Number(a.test) - Number(b.test));
  return (path) => {
    const covering = candidates.find(
      ({ key }) => path === `${key}.rs` || path.startsWith(`${key}/`),
    );
    return covering?.test ?? false;
  };
}

/**
 * Predicate for the test files among `files`, independent of their order. Each module declaration
 * gives a key (its path without `.rs`). The longest key that covers a file decides it, and a
 * production key wins a tie; so a production declaration keeps its file and everything below it,
 * unless a more specific test declaration follows. A declaration is a production one only when it is
 * outside `#[cfg(test)]` and its file is production. A nested declaration matches any key of the same
 * base name.
 */
export function testFileOf(files: readonly RustFile[]): (path: string) => boolean {
  const tests = files.flatMap(({ path, source }) =>
    testModules(source).map((name) => join(moduleFolder(path), name)),
  );
  const declaring = files.map(({ path, source }) => ({ path, modules: productionModules(source) }));
  let production: readonly DeclaringFile[] = [];
  for (;;) {
    const isTest = judge(tests, production);
    const next = declaring.filter(({ path }) => !isTest(path));
    if (next.length === production.length) return isTest;
    production = next;
  }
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
