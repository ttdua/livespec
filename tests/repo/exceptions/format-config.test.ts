import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { cleanupTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import {
  formatConfigFindings,
  strayConfigFindings,
} from "../../../scripts/lint/exceptions/format-config.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import { ROOT } from "../helpers.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

const FORMAT_PATTERNS = [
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

const STRAYS = [
  "packages/a/bunfig.toml",
  "packages/a/.oxlintrc.json",
  ".oxlintrc.jsonc",
  "packages/a/oxlint.config.ts",
  ".oxfmtrc.json",
  "packages/a/.oxfmtrc.jsonc",
  "oxfmt.config.ts",
  ".prettierrc",
  "packages/a/.prettierrc.json",
  "prettier.config.js",
  ".prettierignore",
  "packages/a/.eslintignore",
];

const ROOT_ONLY = "the root configuration is the only one";

test("the repository's [fmt] exclusions are entries 11 to 19", async () => {
  const bunfig = Bun.TOML.parse(await Bun.file(join(ROOT, "bunfig.toml")).text());
  expect(formatConfigFindings(bunfig).map((finding) => finding.content)).toEqual(
    FORMAT_PATTERNS.map((pattern) => `fmt.ignorePatterns: ${pattern}`),
  );
});

test("a [lint] section is refused because it overrides .oxlintrc.json", () => {
  expect(formatConfigFindings({ fmt: { printWidth: 100, ignorePatterns: [] }, lint: {} })).toEqual([
    { file: "bunfig.toml", content: "lint", refusal: "it overrides .oxlintrc.json" },
  ]);
});

test("a [fmt] setting other than the line width and the exclusions is reported", () => {
  expect(formatConfigFindings({ fmt: { semi: false } }).map((finding) => finding.content)).toEqual([
    "fmt.semi: false",
  ]);
});

test("the root configuration files are accepted", async () => {
  const root = await temporaryProject({ "bunfig.toml": "", "src/a.ts": "" });
  expect(strayConfigFindings(openProject(root))).toEqual([]);
});

test("stray configuration files are refused", async () => {
  const root = await temporaryProject(Object.fromEntries(STRAYS.map((file) => [file, "{}\n"])));
  expect(strayConfigFindings(openProject(root))).toEqual(
    [...STRAYS].toSorted().map((file) => ({ file, content: file, refusal: ROOT_ONLY })),
  );
});

test("fixture inputs that no tool reads are accepted", async () => {
  const root = await temporaryProject({
    "tests/repo/fixtures/lint-config/production.oxlintrc.json": "{}\n",
  });
  expect(strayConfigFindings(openProject(root))).toEqual([]);
});

test("configuration files inside the lint-config fixtures are refused", async () => {
  const root = await temporaryProject({
    "tests/repo/fixtures/lint-config/.oxlintrc.json": "{}\n",
    "tests/repo/fixtures/lint-config/.prettierrc": "{}\n",
  });
  expect(strayConfigFindings(openProject(root))).toEqual([
    {
      file: "tests/repo/fixtures/lint-config/.oxlintrc.json",
      content: "tests/repo/fixtures/lint-config/.oxlintrc.json",
      refusal: ROOT_ONLY,
    },
    {
      file: "tests/repo/fixtures/lint-config/.prettierrc",
      content: "tests/repo/fixtures/lint-config/.prettierrc",
      refusal: ROOT_ONLY,
    },
  ]);
});

test("a [fmt] that is not a table is reported", () => {
  expect(formatConfigFindings({ fmt: "x" })).toEqual([
    { file: "bunfig.toml", content: 'fmt: "x"' },
  ]);
});

test("a malformed [fmt] keeps the findings of the other sections", () => {
  expect(formatConfigFindings({ fmt: false, lint: {} })).toEqual([
    { file: "bunfig.toml", content: "lint", refusal: "it overrides .oxlintrc.json" },
    { file: "bunfig.toml", content: "fmt: false" },
  ]);
});

test("a bunfig that is not a table is refused", () => {
  expect(formatConfigFindings([])).toEqual([
    { file: "bunfig.toml", content: "[]", refusal: "it is not a TOML table" },
  ]);
});

test("a prettier key in a manifest is refused", async () => {
  const root = await temporaryProject({
    "packages/a/package.json": JSON.stringify({ name: "a", prettier: {} }),
    "packages/b/package.json": JSON.stringify({ name: "b" }),
  });
  expect(strayConfigFindings(openProject(root))).toEqual([
    { file: "packages/a/package.json", content: "prettier", refusal: "bun fmt reads it" },
  ]);
});

test("stray configuration files with non-ASCII names are refused under their real name", async () => {
  const root = await temporaryProject({ "gói/.prettierrc": "{}\n" });
  expect(strayConfigFindings(openProject(root))).toEqual([
    { file: "gói/.prettierrc", content: "gói/.prettierrc", refusal: ROOT_ONLY },
  ]);
});

test("a tracked file that git ignores is refused", async () => {
  const root = await temporaryProject({ ".gitignore": "ignored.ts\n", "ignored.ts": "" });
  expect(strayConfigFindings(openProject(root))).toEqual([
    {
      file: "ignored.ts",
      content: "ignored.ts",
      refusal: "bun lint and bun fmt skip a file that git ignores",
    },
  ]);
});

test("the repository has no stray configuration and no ignored tracked file", () => {
  expect(strayConfigFindings(openProject(ROOT))).toEqual([]);
});

test("a malformed manifest is named in the error", async () => {
  const root = await temporaryProject({ "packages/a/package.json": "{" });
  const project = openProject(root);
  expect(() => strayConfigFindings(project)).toThrow("packages/a/package.json: SyntaxError");
});

test("a production file whose name bun lint skips is refused", async () => {
  const skipped = [
    "packages/a/src/a.TS",
    "packages/a/src/a.min.ts",
    "packages/a/src/b.Svelte",
    "packages/a/src/find-min.ts",
    "scripts/x_min.js",
  ];
  const read = [
    "packages/a/src/min.ts",
    "packages/a/src/admin.ts",
    "packages/a/src/a-MIN.ts",
    "packages/a/src/find-min/a.ts",
    "packages/a/tests/find-min.ts",
    "packages/a/tests/b.TS",
    "packages/a/src/README.MD",
  ];
  const root = await temporaryProject(
    Object.fromEntries([...skipped, ...read].map((file) => [file, ""])),
  );
  expect(strayConfigFindings(openProject(root))).toEqual(
    skipped.map((file) => ({
      file,
      content: file,
      refusal: "bun lint skips a file with this name",
    })),
  );
});

test.each([
  "Bunfig.toml",
  ".Prettierrc",
  "packages/a/.PrettierIgnore",
  "packages/a/Prettier.config.js",
  "packages/a/BUNFIG.toml",
  "packages/a/.ESLintIgnore",
  "OXFMT.config.ts",
])("a configuration name in any letter case is refused: %s", async (file) => {
  const root = await temporaryProject({ [file]: "{}\n" }, { untracked: [] });
  const found = strayConfigFindings(openProject(root));
  expect(found).toContainEqual({ file, content: file, refusal: ROOT_ONLY });
});

test.each([".OxlintRC.json", "BunFig.toml"])(
  "the root %s is not the root configuration in that spelling",
  async (file) => {
    const project = openProject(await temporaryProject({}));
    expect(strayConfigFindings({ ...project, files: [file] })).toEqual([
      { file, content: file, refusal: ROOT_ONLY },
    ]);
  },
);

test("a prettier key in Package.JSON is refused", async () => {
  const file = "packages/a/Package.JSON";
  const root = await temporaryProject({ [file]: '{ "prettier": {} }' });
  expect(strayConfigFindings(openProject(root))).toEqual([
    { file, content: "prettier", refusal: "bun fmt reads it" },
  ]);
});

test.each(["package.yaml", "packages/a/Package.YAML"])("%s is refused", async (file) => {
  const root = await temporaryProject({ [file]: "name: a\n" });
  expect(strayConfigFindings(openProject(root))).toEqual([
    { file, content: file, refusal: "bun fmt reads it" },
  ]);
});
