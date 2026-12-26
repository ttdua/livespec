/**
 * Refuses lint attributes in production Rust: the `src/` folder and `build.rs` of every crate under the
 * root given as the first argument (default: the working directory), without test modules.
 */
import { Glob } from "bun";
import { join } from "node:path";
import { testFileOf } from "./exceptions/rust.ts";
import { lintAttributes } from "./rust-attributes.ts";

const root = process.argv[2] ?? ".";

const paths = ["crates/*/src/**/*.rs", "crates/*/build.rs"]
  .flatMap((pattern) => Array.from(new Glob(pattern).scanSync({ cwd: root })))
  .toSorted();
const files = await Promise.all(
  paths.map(async (path) => ({ path, source: await Bun.file(join(root, path)).text() })),
);
const isTest = testFileOf(files);
const findings = files
  .filter(({ path }) => !isTest(path))
  .flatMap(({ path, source }) =>
    lintAttributes(source).map(
      ({ line, text }) => `${path}:${line}: lint attribute in production code: ${text}`,
    ),
  );
for (const finding of findings) process.stderr.write(`${finding}\n`);
process.exitCode = findings.length === 0 ? 0 : 1;
