import { afterAll, expect, test } from "bun:test";
import { cleanupTemp } from "../../../packages/repo-git/tests/support/temp.ts";
import { openProject } from "../../../scripts/lint/exceptions/project.ts";
import { readStrictLevel } from "../../../scripts/lint/exceptions/strict-level.ts";
import { toolConfigFindings } from "../../../scripts/lint/exceptions/tool-config.ts";
import {
  typecheckFindings,
  typecheckProjectFindings,
} from "../../../scripts/lint/exceptions/typecheck-config.ts";
import { ROOT } from "../helpers.ts";
import { temporaryProject } from "./support.ts";

afterAll(() => {
  cleanupTemp();
});

const LEVEL = {
  extends: "../base.json",
  compilerOptions: { strict: true },
  include: ["src", "tests"],
  contentMappers: [{ package: "mapper" }],
};

const STRICT_CONFIG = {
  extends: "../base.json",
  compilerOptions: { strict: true },
  include: ["src", "tests"],
  contentMappers: [{ package: "mapper" }],
};

const STRICT_FAMILY = [
  "strict",
  "alwaysStrict",
  "noImplicitAny",
  "noImplicitThis",
  "strictBindCallApply",
  "strictBuiltinIteratorReturn",
  "strictFunctionTypes",
  "strictNullChecks",
  "strictPropertyInitialization",
  "useUnknownInCatchVariables",
];

const LEVEL_OPTIONS = [
  "noUncheckedIndexedAccess",
  "exactOptionalPropertyTypes",
  "noImplicitOverride",
  "noFallthroughCasesInSwitch",
  "noImplicitReturns",
];

const unnamed = (file: string) => ({
  file,
  content: "not in lint/strict-level.json",
  refusal: "the strict level must name it",
});

const contents = (config: unknown, level?: typeof LEVEL): string[] =>
  typecheckFindings("tsconfig.json", config, level).map((finding) => finding.content);

test.each([
  ["the level itself", STRICT_CONFIG, []],
  ["a further include pattern", { ...STRICT_CONFIG, include: ["src", "tests", "e2e"] }, []],
  [
    "a missing option",
    { ...STRICT_CONFIG, compilerOptions: {} },
    ["compilerOptions.strict: missing"],
  ],
  [
    "a false option",
    { ...STRICT_CONFIG, compilerOptions: { strict: false } },
    ["compilerOptions.strict: false"],
  ],
  [
    "skipLibCheck",
    { ...STRICT_CONFIG, compilerOptions: { strict: true, skipLibCheck: true } },
    ["compilerOptions.skipLibCheck: true"],
  ],
  [
    "noCheck",
    { ...STRICT_CONFIG, compilerOptions: { strict: true, noCheck: true } },
    ["compilerOptions.noCheck: true"],
  ],
  [
    "each exclude pattern",
    { ...STRICT_CONFIG, exclude: ["a", "b/**"] },
    ["exclude: a", "exclude: b/**"],
  ],
  ["a missing folder", { ...STRICT_CONFIG, include: ["src"] }, ["include: missing tests"]],
  ["another extends", { ...STRICT_CONFIG, extends: "./loose.json" }, ['extends: "./loose.json"']],
  ["a lost extends", { ...STRICT_CONFIG, extends: undefined }, ["extends: missing"]],
  ["other content mappers", { ...STRICT_CONFIG, contentMappers: [] }, ["contentMappers: []"]],
  [
    "compiler options that are no object",
    { ...STRICT_CONFIG, compilerOptions: 1 },
    ["compilerOptions: 1", "compilerOptions.strict: missing"],
  ],
  ["an exclude that is no list", { ...STRICT_CONFIG, exclude: "a" }, ['exclude: "a"']],
  [
    "an include that is no list",
    { ...STRICT_CONFIG, include: "src" },
    ['include: "src"', "include: missing src", "include: missing tests"],
  ],
])("against a level: %s", (_name, config, expected) => {
  expect(contents(config, LEVEL)).toEqual(expected);
});

test.each([...STRICT_FAMILY, ...LEVEL_OPTIONS, "skipLibCheck", "noCheck"])(
  "%s is reported when it is loose, with and without a level",
  (option) => {
    const loose = option === "skipLibCheck" || option === "noCheck";
    const config = { ...STRICT_CONFIG, compilerOptions: { strict: true, [option]: loose } };
    const expected = [`compilerOptions.${option}: ${loose}`];
    expect(contents(config, LEVEL)).toEqual(expected);
    expect(contents({ compilerOptions: config.compilerOptions })).toEqual(expected);
  },
);

test.each([
  ["a strict flag as text", { strict: "false" }, 'compilerOptions.strict: "false"'],
  ["a null flag", { noImplicitAny: null }, "compilerOptions.noImplicitAny: null"],
  ["skipLibCheck as text", { skipLibCheck: "true" }, 'compilerOptions.skipLibCheck: "true"'],
])("without a level an unexpected value is reported: %s", (_name, compilerOptions, expected) => {
  expect(contents({ compilerOptions })).toEqual([expected]);
});

test.each(["outDir", "declarationDir"])("%s is reported, with and without a level", (option) => {
  const compilerOptions = { strict: true, [option]: "src" };
  const expected = [`compilerOptions.${option}: "src"`];
  expect(contents({ ...STRICT_CONFIG, compilerOptions }, LEVEL)).toEqual(expected);
  expect(contents({ compilerOptions })).toEqual(expected);
});

test("without a level an extends is reported", () => {
  expect(contents({ extends: ["./a.json"] })).toEqual(['extends: ["./a.json"]']);
});

test("a configuration that is no object cannot be approved", () => {
  expect(typecheckFindings("tsconfig.json", [], undefined)).toEqual([
    { file: "tsconfig.json", content: "[]", refusal: "it is not a JSON object" },
  ]);
});

test("every tsconfig outside test code is read, and a comment gives nothing", async () => {
  const root = await temporaryProject({
    "tsconfig.json": '// note\n{ "compilerOptions": { "strict": true } }\n',
    "packages/a/tsconfig.build.json": '{ "exclude": ["x"] }\n',
    "tests/fixtures/tsconfig.json": '{ "exclude": ["y"] }\n',
    "not-tsconfig.json": '{ "exclude": ["z"] }\n',
  });
  expect(
    typecheckProjectFindings(openProject(root), {
      "tsconfig.json": { compilerOptions: { strict: true } },
      "gone/tsconfig.json": {},
    }),
  ).toEqual([
    { file: "packages/a/tsconfig.build.json", content: "exclude: x" },
    unnamed("packages/a/tsconfig.build.json"),
    { file: "gone/tsconfig.json", content: "missing" },
  ]);
});

test.each(["packages/x/src/tsconfig.json", "packages/x/src/TSConfig.json"])(
  "a nested %s the strict level does not name is refused",
  async (file) => {
    const root = await temporaryProject({ [file]: "{}\n" });
    expect(typecheckProjectFindings(openProject(root), {})).toEqual([unnamed(file)]);
  },
);

test("a tsconfig the parser refuses is a clear error", async () => {
  const root = await temporaryProject({ "tsconfig.json": "{\n" });
  expect(() => typecheckProjectFindings(openProject(root), {})).toThrow("tsconfig.json: ");
});

test("the repository's loosened settings are entries 25 to 28", () => {
  const project = openProject(ROOT);
  const level = readStrictLevel(project);
  expect([
    ...typecheckProjectFindings(project, level.typecheck),
    ...toolConfigFindings(project, level.clippy),
  ]).toEqual([
    { file: "apps/web/tsconfig.check.json", content: "exclude: src/svelte-shim.d.ts" },
    { file: "tsconfig.json", content: "compilerOptions.skipLibCheck: true" },
    { file: "tsconfig.json", content: "exclude: tests/repo/fixtures/remote-files" },
    { file: "tsconfig.json", content: "exclude: tests/repo/fixtures/typecheck-error" },
  ]);
});

test.each([[["nothing"]], [[]]])(
  "an own include that replaces the inherited folders is reported: %j",
  (include) => {
    const inheriting = { extends: "./tsconfig.json" };
    expect(
      typecheckFindings("tsconfig.check.json", { ...inheriting, include }, inheriting),
    ).toEqual([{ file: "tsconfig.check.json", content: `include: ${JSON.stringify(include)}` }]);
  },
);

test.each([false, "true", null])("noUncheckedSideEffectImports set to %p is reported", (value) => {
  const compilerOptions = { noUncheckedSideEffectImports: value };
  expect(contents({ compilerOptions })).toEqual([
    `compilerOptions.noUncheckedSideEffectImports: ${JSON.stringify(value)}`,
  ]);
});

test("noUncheckedSideEffectImports set to true passes", () => {
  expect(contents({ compilerOptions: { noUncheckedSideEffectImports: true } })).toEqual([]);
});

test.each([
  "jsconfig.json",
  "packages/a/src/JSConfig.json",
  "jsconfig.build.json",
  "TSConfig.json",
])("an unnamed %s is read and refused", async (file) => {
  const root = await temporaryProject({ [file]: '{ "compilerOptions": { "strict": false } }' });
  expect(typecheckProjectFindings(openProject(root), {})).toEqual([
    { file, content: "compilerOptions.strict: false" },
    { file, content: "not in lint/strict-level.json", refusal: "the strict level must name it" },
  ]);
});
