import { expect, test } from "bun:test";
import { resolve } from "node:path";
import * as v from "valibot";
import { ROOT, readJson } from "./helpers";

const FORMAT_EXCLUSIONS = [
  "docs/**",
  "openspec/**",
  "LICENSE.md",
  "packages/adapter-bun/**",
  "packages/packs/bundled/**",
  "packages/durable-docs/tests/domain/fixtures/**",
  "packages/forge/tests/fixtures/**",
  "tests/repo/fixtures/remote-files/**",
  "tests/repo/fixtures/typecheck-error/**",
];
const LINT_EXCLUSIONS = [
  "packages/adapter-bun/**",
  "tests/repo/fixtures/remote-files/**",
  "tests/repo/fixtures/lint/**",
  "tests/repo/fixtures/typecheck-error/**",
];

const formatSection = v.strictObject({
  printWidth: v.literal(100),
  ignorePatterns: v.array(v.string()),
});

const bunfig = async (): Promise<unknown> =>
  Bun.TOML.parse(await Bun.file(resolve(ROOT, "bunfig.toml")).text());

test("exclusions are exactly the named ones", async () => {
  const lint = await readJson(".oxlintrc.json", v.object({ ignorePatterns: v.array(v.string()) }));
  const format = v.parse(v.object({ fmt: formatSection }), await bunfig());

  expect(lint.ignorePatterns).toEqual(LINT_EXCLUSIONS);
  expect(format.fmt.ignorePatterns).toEqual(FORMAT_EXCLUSIONS);
});

test("bunfig.toml configures only the formatter", async () => {
  expect(Object.keys(v.parse(v.record(v.string(), v.unknown()), await bunfig()))).toEqual(["fmt"]);
});

test("[fmt] accepts only the line width and the exclusions", () => {
  const section = { printWidth: 100, ignorePatterns: [] };
  expect(v.is(formatSection, section)).toBe(true);
  expect(v.is(formatSection, { ...section, semi: false })).toBe(false);
  expect(v.is(formatSection, { ...section, printWidth: 200 })).toBe(false);
});
