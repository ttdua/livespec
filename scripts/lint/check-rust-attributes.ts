/**
 * Refuses lint attributes in production Rust: the `src/` folder and `build.rs` of every crate under the
 * root given as the first argument (default: the working directory), without test modules.
 */
import { Glob } from "bun";
import { basename, dirname, join } from "node:path";
import { lintAttributes, testModules } from "./rust-attributes.ts";

const root = process.argv[2] ?? ".";

/** The folder that holds the out-of-line modules of the Rust file `path`. */
function moduleFolder(path: string): string {
  const folder = dirname(path);
  const name = basename(path, ".rs");
  const isRoot = ["main", "lib", "mod"].includes(name) || /(?:^|\/)src\/bin$/.test(folder);
  return isRoot ? folder : join(folder, name);
}

const paths = ["crates/*/src/**/*.rs", "crates/*/build.rs"]
  .flatMap((pattern) => Array.from(new Glob(pattern).scanSync({ cwd: root })))
  .toSorted();
const files = await Promise.all(
  paths.map(async (path) => ({ path, source: await Bun.file(join(root, path)).text() })),
);
const testPaths = files.flatMap(({ path, source }) =>
  testModules(source).map((name) => join(moduleFolder(path), name)),
);
const findings = files
  .filter(({ path }) => !testPaths.some((t) => path === `${t}.rs` || path.startsWith(`${t}/`)))
  .flatMap(({ path, source }) =>
    lintAttributes(source).map(
      ({ line, text }) => `${path}:${line}: lint attribute in production code: ${text}`,
    ),
  );
for (const finding of findings) process.stderr.write(`${finding}\n`);
process.exitCode = findings.length === 0 ? 0 : 1;
