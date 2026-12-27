import { basename } from "node:path";
import { parseConfig, type Project } from "./project.ts";
import { isRecord, type Finding } from "./registry.ts";
import type { StrictLevel } from "./strict-level.ts";

type Level = StrictLevel["typecheck"][string];
type Options = Readonly<Record<string, unknown>>;

/** Options that loosen the check unless they are `true`, when a file sets them. */
const MUST_BE_ON: ReadonlySet<string> = new Set([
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
  "noUncheckedIndexedAccess",
  "exactOptionalPropertyTypes",
  "noImplicitOverride",
  "noFallthroughCasesInSwitch",
  "noImplicitReturns",
  "noUncheckedSideEffectImports",
]);
/** Options that loosen the check unless they are `false`, when a file sets them. */
const MUST_BE_OFF: ReadonlySet<string> = new Set(["skipLibCheck", "noCheck"]);
/** Options that loosen the check whenever a file sets them. */
const MUST_BE_UNSET: ReadonlySet<string> = new Set(["outDir", "declarationDir"]);

function isStrictValue(name: string, value: unknown): boolean {
  if (MUST_BE_ON.has(name)) return value === true;
  if (MUST_BE_UNSET.has(name)) return false;
  return !MUST_BE_OFF.has(name) || value === false;
}

/** `<label>: <value>` when the value is not the required one, `missing` when it is absent. */
function difference(label: string, value: unknown, required: unknown): readonly string[] {
  if (Bun.deepEquals(value, required, true)) return [];
  return [`${label}: ${value === undefined ? "missing" : JSON.stringify(value)}`];
}

function optionFindings(value: unknown, required: Options): readonly string[] {
  const options = isRecord(value) ? value : {};
  const malformed =
    value === undefined || isRecord(value) ? [] : [`compilerOptions: ${JSON.stringify(value)}`];
  const loose = Object.entries(options)
    .filter(([name, setting]) => !Object.hasOwn(required, name) && !isStrictValue(name, setting))
    .map(([name, setting]) => `compilerOptions.${name}: ${JSON.stringify(setting)}`);
  const unmet = Object.entries(required).flatMap(([name, setting]) =>
    difference(`compilerOptions.${name}`, options[name], setting),
  );
  return [...malformed, ...unmet, ...loose];
}

function excludeFindings(value: unknown): readonly string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return [`exclude: ${JSON.stringify(value)}`];
  const patterns: readonly unknown[] = value;
  return patterns.map(
    (pattern) => `exclude: ${typeof pattern === "string" ? pattern : JSON.stringify(pattern)}`,
  );
}

function includeFindings(value: unknown, level: Level | undefined): readonly string[] {
  const inherited = level?.extends !== undefined && level.include === undefined;
  if (inherited && value !== undefined) return [`include: ${JSON.stringify(value)}`];
  const required = level?.include ?? [];
  const patterns: readonly unknown[] = Array.isArray(value) ? value : [];
  const malformed =
    value === undefined ||
    (Array.isArray(value) && patterns.every((pattern) => typeof pattern === "string"))
      ? []
      : [`include: ${JSON.stringify(value)}`];
  const missing = required
    .filter((pattern) => !patterns.includes(pattern))
    .map((pattern) => `include: missing ${pattern}`);
  return [...malformed, ...missing];
}

/**
 * Findings for one `tsconfig*.json` or `jsconfig*.json` against what `level` requires of it,
 * `undefined` for a file the strict level does not name: a required option missing or different, a
 * strict option not `true`, `skipLibCheck` or `noCheck` not `false`, `outDir` or `declarationDir`,
 * each `exclude` pattern, a required `include` pattern that is absent, any own `include` where the
 * level expects the inherited one, and an `extends` or `contentMappers` other than the required
 * one. `config` is the parsed file.
 */
export function typecheckFindings(
  file: string,
  config: unknown,
  level: Level | undefined,
): readonly Finding[] {
  if (!isRecord(config))
    return [{ file, content: JSON.stringify(config), refusal: "it is not a JSON object" }];
  return [
    ...optionFindings(config["compilerOptions"], level?.compilerOptions ?? {}),
    ...excludeFindings(config["exclude"]),
    ...includeFindings(config["include"], level),
    ...difference("extends", config["extends"], level?.extends),
    ...difference("contentMappers", config["contentMappers"], level?.contentMappers),
  ].map((content) => ({ file, content }));
}

const isTypecheckConfig = (file: string): boolean => /^[tj]sconfig.*\.json$/iu.test(basename(file));

/** Findings for one file of the project, with a refused one when `level` does not name it. */
function fileFindings(
  project: Project,
  file: string,
  level: StrictLevel["typecheck"],
): readonly Finding[] {
  const config = parseConfig(project, file, (text) => Bun.JSONC.parse(text));
  const unnamed: readonly Finding[] = Object.hasOwn(level, file)
    ? []
    : [
        {
          file,
          content: "not in lint/strict-level.json",
          refusal: "the strict level must name it",
        },
      ];
  return [...typecheckFindings(file, config, level[file]), ...unnamed];
}

/**
 * Findings for every `tsconfig*.json` and `jsconfig*.json`, in any letter case, outside test code
 * and lint exclusions, a refused one for each that `level` does not name, and `missing` for each
 * file that `level` names and the project lacks. Throws when a file cannot be parsed.
 */
export function typecheckProjectFindings(
  project: Project,
  level: StrictLevel["typecheck"],
): readonly Finding[] {
  const found = project.files
    .filter((file) => isTypecheckConfig(file) && !project.isExempt(file))
    .flatMap((file) => fileFindings(project, file, level));
  const missing = Object.keys(level)
    .filter((file) => !project.files.includes(file))
    .map((file) => ({ file, content: "missing" }));
  return [...found, ...missing];
}
