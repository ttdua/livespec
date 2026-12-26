import { expect, test } from "bun:test";
import { join } from "node:path";
import * as v from "valibot";
import { lintConfigFindings } from "../../../scripts/lint/exceptions/lint-config.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import {
  readStrictLevel,
  type StrictLevel,
} from "../../../scripts/lint/exceptions/strict-level.ts";
import { ROOT } from "../helpers.ts";

type Config = Readonly<Record<string, unknown>>;

const ASSERTION = ["error", { assertionStyle: "never" }];
const RULES: Config = {
  "eslint/no-console": "error",
  "typescript/consistent-type-assertions": ASSERTION,
};
const LEVEL: StrictLevel["lint"] = {
  plugins: ["eslint", "typescript"],
  jsPlugins: ["./plugin.ts"],
  categories: { correctness: "error" },
  rules: RULES,
};
const BASE: Config = {
  plugins: ["eslint", "typescript"],
  jsPlugins: ["./plugin.ts"],
  categories: { correctness: "error" },
  rules: RULES,
};

const withRules = (rules: Config): Config => ({ ...BASE, rules: { ...RULES, ...rules } });

function contents(config: unknown): readonly string[] {
  return lintConfigFindings(config, LEVEL).map((finding) => finding.content);
}

test("the base configuration meets the level", () => {
  expect(contents(BASE)).toEqual([]);
  expect(lintConfigFindings(BASE, LEVEL)).toEqual([]);
});

test.each([["off"], ["allow"], [0]])("the rule set to %p is off", (value) => {
  expect(contents(withRules({ "eslint/no-console": value }))).toEqual(["rules.no-console: off"]);
});

test.each([["warn"], [1]])("the rule set to %p is warn", (value) => {
  expect(contents(withRules({ "eslint/no-console": value }))).toEqual(["rules.no-console: warn"]);
});

test("a rule removed from the configuration is missing", () => {
  expect(
    contents({ ...BASE, rules: { "typescript/consistent-type-assertions": ASSERTION } }),
  ).toEqual(["rules.no-console: missing"]);
});

test("a rule with other options is reported with its value", () => {
  expect(
    contents(
      withRules({ "typescript/consistent-type-assertions": ["error", { assertionStyle: "as" }] }),
    ),
  ).toEqual(['rules.consistent-type-assertions: ["error",{"assertionStyle":"as"}]']);
});

test("a second spelling of a rule set to off is reported", () => {
  expect(contents(withRules({ "no-console": "off" }))).toEqual(["rules.no-console: off"]);
});

test("a level rule under another plugin is missing", () => {
  expect(
    contents({
      ...BASE,
      rules: { "eslint/no-console": "error", "eslint/consistent-type-assertions": ASSERTION },
    }),
  ).toEqual(["rules.consistent-type-assertions: missing"]);
  expect(
    contents({
      ...BASE,
      rules: { "eslint/no-console": "error", "consistent-type-assertions": ASSERTION },
    }),
  ).toEqual(["rules.consistent-type-assertions: missing"]);
});

test("a bare name is the eslint rule of the same name", () => {
  expect(
    contents({
      ...BASE,
      rules: { "no-console": "error", "typescript/consistent-type-assertions": ASSERTION },
    }),
  ).toEqual([]);
});

test("a rule under another plugin that is off is reported with its own missing rule", () => {
  expect(
    contents({
      ...BASE,
      rules: { "eslint/no-console": "error", "eslint/consistent-type-assertions": "off" },
    }),
  ).toEqual(["rules.consistent-type-assertions: missing", "rules.consistent-type-assertions: off"]);
});

test("a level rule turned off under its own name is reported", () => {
  expect(contents(withRules({ "typescript/consistent-type-assertions": "off" }))).toEqual([
    "rules.consistent-type-assertions: off",
  ]);
});

test("a rule set to warn with options reports its options", () => {
  expect(contents(withRules({ "eslint/no-console": ["warn", { allow: ["x"] }] }))).toEqual([
    'rules.no-console: ["warn",{"allow":["x"]}]',
  ]);
});

test("a rule set to off with options reports its options", () => {
  expect(contents(withRules({ "eslint/no-console": ["off", { allow: [] }] }))).toEqual([
    'rules.no-console: ["off",{"allow":[]}]',
  ]);
});

test("a rule enabled only by a category is reported when it is turned off", () => {
  expect(contents(withRules({ "no-debugger": "off" }))).toEqual(["rules.no-debugger: off"]);
});

test("a rule outside the level at warn is reported", () => {
  expect(contents(withRules({ "no-debugger": "warn" }))).toEqual(["rules.no-debugger: warn"]);
});

test.each([["error"], ["2"], [2], ["deny"]])(
  "a rule outside the level set to %p without options is accepted",
  (value) => {
    expect(contents(withRules({ "no-debugger": value }))).toEqual([]);
  },
);

test("a rule outside the level with options is reported with its value", () => {
  expect(contents(withRules({ "unicorn/no-array-sort": ["error", { x: 1 }] }))).toEqual([
    'rules.no-array-sort: ["error",{"x":1}]',
  ]);
});

test("an ignore pattern is reported", () => {
  expect(contents({ ...BASE, ignorePatterns: ["a/**"] })).toEqual(["ignorePatterns: a/**"]);
});

test("a test pattern is reported", () => {
  expect(contents({ ...BASE, settings: { livespec: { testFiles: ["tests/**"] } } })).toEqual([
    "settings.livespec.testFiles: tests/**",
  ]);
});

test("an override for a pattern outside testFiles that turns a rule off is reported", () => {
  expect(
    contents({
      ...BASE,
      overrides: [{ files: ["packages/**"], rules: { "eslint/no-console": "off" } }],
    }),
  ).toEqual(["overrides[packages/**].rules.no-console: off"]);
});

test("an override for a pattern outside testFiles with a key other than files and rules is reported", () => {
  expect(
    contents({
      ...BASE,
      overrides: [{ files: ["packages/**"], plugins: ["react"] }],
    }),
  ).toEqual(['overrides[packages/**].plugins: ["react"]']);
});

test("an override for a pattern in testFiles that turns rules off is accepted", () => {
  expect(
    contents({
      ...BASE,
      settings: { livespec: { testFiles: ["tests/**"] } },
      overrides: [{ files: ["tests/**"], rules: { "eslint/no-console": "off" } }],
    }),
  ).toEqual(["settings.livespec.testFiles: tests/**"]);
});

test("an override with a bare file name relaxes that name at any depth", () => {
  expect(
    contents({
      ...BASE,
      settings: { livespec: { testFiles: ["e2e.config.ts"] } },
      overrides: [{ files: ["e2e.config.ts"], rules: { "eslint/no-console": "off" } }],
    }),
  ).toEqual([
    "settings.livespec.testFiles: e2e.config.ts",
    "overrides[e2e.config.ts].rules.no-console: off",
  ]);
});

test("an override with a ./ file name is test-only when testFiles lists the root file", () => {
  expect(
    contents({
      ...BASE,
      settings: { livespec: { testFiles: ["e2e.config.ts"] } },
      overrides: [{ files: ["./e2e.config.ts"], rules: { "eslint/no-console": "off" } }],
    }),
  ).toEqual(["settings.livespec.testFiles: e2e.config.ts"]);
});

test("a missing plugin is reported", () => {
  expect(contents({ ...BASE, plugins: ["eslint"] })).toEqual(["plugins: missing typescript"]);
});

test("a category lowered below the level is reported", () => {
  expect(contents({ ...BASE, categories: { correctness: "warn" } })).toEqual([
    "categories.correctness: warn",
  ]);
});

test("a top-level key the checker does not know is reported", () => {
  expect(contents({ ...BASE, extends: "x" })).toEqual(['extends: "x"']);
});

test("a settings key other than testFiles is reported", () => {
  expect(contents({ ...BASE, settings: { livespec: { report: "x" } } })).toEqual([
    'settings.livespec.report: "x"',
  ]);
});

test("a configuration that is not an object is refused", () => {
  expect(lintConfigFindings([], LEVEL)).toEqual([
    { file: ".oxlintrc.json", content: "[]", refusal: "it is not a JSON object" },
  ]);
});

test("findings name .oxlintrc.json", () => {
  expect(lintConfigFindings({ ...BASE, ignorePatterns: ["a/**"] }, LEVEL)).toEqual([
    { file: ".oxlintrc.json", content: "ignorePatterns: a/**" },
  ]);
});

test("the repository's lint configuration loosens exactly entries 7 to 10 and 20 to 24", async () => {
  const config: unknown = JSON.parse(await Bun.file(join(ROOT, ".oxlintrc.json")).text());
  const level = readStrictLevel(openProject(ROOT)).lint;

  expect(lintConfigFindings(config, level).map((finding) => finding.content)).toEqual([
    "ignorePatterns: packages/adapter-bun/**",
    "ignorePatterns: tests/repo/fixtures/remote-files/**",
    "ignorePatterns: tests/repo/fixtures/lint/**",
    "ignorePatterns: tests/repo/fixtures/typecheck-error/**",
    "settings.livespec.testFiles: packages/*/tests/**",
    "settings.livespec.testFiles: tests/**",
    "settings.livespec.testFiles: e2e/**",
    "settings.livespec.testFiles: e2e.config.ts",
    "settings.livespec.testFiles: crates/*/tests/**",
  ]);
});

const OFF_SPELLINGS: readonly unknown[] = ["off", "allow", 0, "0"];

const ruleTable = v.record(v.string(), v.unknown());
const lintFile = v.looseObject({
  rules: ruleTable,
  settings: v.optional(
    v.looseObject({ livespec: v.looseObject({ testFiles: v.array(v.string()) }) }),
  ),
  overrides: v.optional(
    v.array(v.looseObject({ files: v.array(v.string()), rules: v.optional(ruleTable, {}) })),
    [],
  ),
});

/** Rules that `config` turns on for production code and `held` does not name. */
function unheldRules(config: unknown, held: ReadonlySet<string>): readonly string[] {
  const file = v.parse(lintFile, config);
  const testFiles = file.settings?.livespec.testFiles ?? [];
  const isTestOnly = (pattern: string): boolean =>
    pattern.includes("/") && testFiles.includes(pattern.replace(/^\.\//, ""));
  const production = file.overrides.filter((item) => !item.files.every(isTestOnly));
  const ownedBy = (name: string): boolean =>
    held.has(name) || (!name.includes("/") && held.has(`eslint/${name}`));

  return [file, ...production]
    .flatMap((item) => Object.entries(item.rules))
    .filter(([, value]) => {
      const severity = Array.isArray(value) ? value[0] : value;
      return !OFF_SPELLINGS.includes(severity);
    })
    .map(([key]) => key)
    .filter((key) => !ownedBy(key));
}

test("a rule enabled only by an override for production code is not held", () => {
  const config = {
    rules: { "eslint/no-console": "error" },
    settings: { livespec: { testFiles: ["tests/**"] } },
    overrides: [
      { files: ["packages/**"], rules: { "eslint/no-debugger": "error", "no-empty": "off" } },
      { files: ["./tests/**"], rules: { "eslint/no-alert": "error" } },
      { files: ["tests/**", "apps/**"], rules: { "eslint/no-var": ["warn"] } },
    ],
  };

  expect(unheldRules(config, new Set(["eslint/no-console"]))).toEqual([
    "eslint/no-debugger",
    "eslint/no-var",
  ]);
});

test("the strict level holds every configured rule", async () => {
  const config: unknown = JSON.parse(await Bun.file(join(ROOT, ".oxlintrc.json")).text());
  const level = readStrictLevel(openProject(ROOT)).lint;

  expect(unheldRules(config, new Set(Object.keys(level.rules)))).toEqual([]);
});

test.each([
  [["p/a/**", "p/b/**"], ["overrides[p/** except p/a/**,p/b/**].rules.no-console: off"]],
  [[], ["overrides[p/**].rules.no-console: off"]],
  ["p/a/**", ['overrides[p/**].excludeFiles: "p/a/**"', "overrides[p/**].rules.no-console: off"]],
  [[1], ["overrides[p/**].excludeFiles: [1]", "overrides[p/**].rules.no-console: off"]],
])("an override is labelled with its excludeFiles: %j", (excludeFiles, expected) => {
  expect(
    contents({
      ...BASE,
      overrides: [{ files: ["p/**"], excludeFiles, rules: { "eslint/no-console": "off" } }],
    }),
  ).toEqual(expected);
});
