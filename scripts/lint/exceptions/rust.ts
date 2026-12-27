import { basename, dirname, isAbsolute, join } from "node:path";
import {
  lintAttributes,
  productionModules,
  sourceReferences,
  testModules,
} from "../rust-attributes.ts";
import type { Project } from "./project.ts";
import type { Finding } from "./registry.ts";

/** A Rust file: its path relative to the root and its text. */
type RustFile = { readonly path: string; readonly source: string };

/** The folder that holds the out-of-line modules of the Rust file `path`. */
function moduleFolder(path: string): string {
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

/** The key of the file that the `path` attribute value `value` in the file `path` names. */
function pathKey(path: string, value: string): string {
  return moduleKey(join(dirname(path), value));
}

/** Predicate for the files that some `path` attribute names; a nested one names any file of its base name. */
function namedByPath(declaring: readonly DeclaringFile[]): (path: string) => boolean {
  const keys = new Set<string>();
  const nestedNames = new Set<string>();
  for (const { path, modules } of declaring) {
    for (const { value, nested } of modules.paths) {
      if (nested) nestedNames.add(basename(pathKey(path, value)));
      else keys.add(pathKey(path, value));
    }
  }
  return (path) => keys.has(moduleKey(path)) || nestedNames.has(basename(moduleKey(path)));
}

/**
 * Predicate for the test files, given the keys of the test declarations, the files whose other
 * declarations count as production ones and the files that a `path` names, whose modules may lie in
 * their own folder.
 */
function judge(
  tests: readonly string[],
  declaring: readonly DeclaringFile[],
  isNamedByPath: (path: string) => boolean,
): (path: string) => boolean {
  const productions: string[] = [];
  const nestedNames = new Set<string>();
  for (const { path, modules } of declaring) {
    const folders = [moduleFolder(path), ...(isNamedByPath(path) ? [dirname(path)] : [])];
    for (const { value, nested } of modules.names) {
      if (nested) nestedNames.add(value);
      else productions.push(...folders.map((folder) => join(folder, value)));
    }
    for (const { value, nested } of modules.paths) {
      if (nested) nestedNames.add(basename(pathKey(path, value)));
      else productions.push(pathKey(path, value));
    }
  }
  const candidates = [
    ...productions.map((key) => ({ key, test: false })),
    ...tests.map((key) => ({ key, test: true })),
  ].toSorted((a, b) => b.key.length - a.key.length || Number(a.test) - Number(b.test));
  return (path) => {
    if (
      path
        .replace(/\.rs$/, "")
        .split("/")
        .some((segment) => nestedNames.has(segment))
    )
      return false;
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
 * outside `#[cfg(test)]` and its file is production. A nested declaration makes every file of its
 * base name, and everything in a folder of that name, production.
 */
export function testFileOf(files: readonly RustFile[]): (path: string) => boolean {
  const tests = files.flatMap(({ path, source }) =>
    testModules(source).map((name) => join(moduleFolder(path), name)),
  );
  const declaring = files.map(({ path, source }) => ({ path, modules: productionModules(source) }));
  const isNamedByPath = namedByPath(declaring);
  let production: readonly DeclaringFile[] = [];
  for (;;) {
    const isTest = judge(tests, production, isNamedByPath);
    const next = declaring.filter(({ path }) => !isTest(path));
    if (next.length === production.length) return isTest;
    production = next;
  }
}

const UNREAD = "the checker does not read that code";

/**
 * Predicate for a `path` value of the file `file` that names a production `.rs` file. A value that
 * is not `resolvable` is judged by base name: every `.rs` file of that name must be a production
 * one.
 */
function readsPath(
  project: Project,
): (file: string, value: string, resolvable: boolean) => boolean {
  const production = new Set(project.production.filter((path) => path.endsWith(".rs")));
  const all = project.files.filter((path) => path.endsWith(".rs"));
  return (file, value, resolvable) => {
    if (!value.endsWith(".rs") || isAbsolute(value)) return false;
    if (resolvable) return production.has(join(dirname(file), value));
    const namesakes = all.filter((path) => basename(path) === basename(value));
    return namesakes.length > 0 && namesakes.every((path) => production.has(path));
  };
}

/** Refused findings for code that the Rust file `file` brings in and the checker does not read. */
function unreadFindings(
  { path: file, source }: RustFile,
  reads: ReturnType<typeof readsPath>,
): readonly Finding[] {
  const { includes, paths } = sourceReferences(source);
  const unread = paths.filter(({ values, resolvable }) =>
    values.some((value) => value === undefined || !reads(file, value, resolvable)),
  );
  return [...includes, ...unread].map(({ line, text }) => ({
    file,
    line,
    content: text,
    refusal: UNREAD,
  }));
}

function attributeFindings({ path, source }: RustFile): readonly Finding[] {
  return lintAttributes(source).map(({ line, item, refusal }) => ({
    file: path,
    line,
    content: item,
    ...(refusal === undefined ? {} : { refusal }),
  }));
}

/**
 * Lint attributes in the production Rust files of `project`, and a refused finding for each
 * `include!` or `path` attribute in them that brings in anything but a production `.rs` file.
 */
export function rustFindings(project: Project): readonly Finding[] {
  const files = project.production
    .filter((path) => path.endsWith(".rs"))
    .map((path) => ({ path, source: project.read(path) }));
  const isTest = testFileOf(files);
  const reads = readsPath(project);
  return files
    .filter(({ path }) => !isTest(path))
    .flatMap((file) => [...attributeFindings(file), ...unreadFindings(file, reads)]);
}
