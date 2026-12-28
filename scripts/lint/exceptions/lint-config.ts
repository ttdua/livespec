import * as v from "valibot";
import { isRecord, type Finding } from "./registry.ts";
import type { StrictLevel } from "./strict-level.ts";

type Level = StrictLevel["lint"];
type Severity = "off" | "warn" | "error";
type Setting = { readonly severity: Severity | undefined; readonly options: string | undefined };

const FILE = ".oxlintrc.json";
const KNOWN_KEYS: readonly string[] = [
  "plugins",
  "jsPlugins",
  "categories",
  "rules",
  "ignorePatterns",
  "settings",
  "overrides",
];
const OVERRIDE_KEYS: readonly string[] = ["files", "excludeFiles", "rules"];
const RECORD = v.custom<Readonly<Record<string, unknown>>>(isRecord);
const STRINGS = v.array(v.string());
const SEVERITIES: Readonly<Record<string, Severity>> = {
  off: "off",
  allow: "off",
  "0": "off",
  warn: "warn",
  "1": "warn",
  error: "error",
  deny: "error",
  "2": "error",
};

const loose = (content: string): Finding => ({ file: FILE, content });
const text = (value: unknown): string => JSON.stringify(value);

function severityOf(value: unknown): Severity | undefined {
  const key = typeof value === "number" || typeof value === "string" ? String(value) : "";
  return Object.hasOwn(SEVERITIES, key) ? SEVERITIES[key] : undefined;
}

/** Severity and canonical options of a rule setting: a severity, or an array of both. */
function settingOf(value: unknown): Setting {
  const list = v.safeParse(v.array(v.unknown()), value);
  if (!list.success) return { severity: severityOf(value), options: undefined };
  const options = list.output.length > 1 ? text(list.output.slice(1)) : undefined;
  return { severity: severityOf(list.output[0]), options };
}

/** The rule name without its plugin prefix; the linter reads both spellings the same way. */
const shortName = (rule: string): string => rule.slice(rule.lastIndexOf("/") + 1);

function describe(value: unknown, setting: Setting): string {
  if (setting.severity === "error") return text(value);
  if (setting.options === undefined && setting.severity !== undefined) return setting.severity;
  return text(value);
}

/** Whether the rule is present under its own name: `eslint/x` also as `x`, nothing else. */
function isPresent(name: string, configured: readonly string[]): boolean {
  if (configured.includes(name)) return true;
  return name.startsWith("eslint/") && configured.includes(name.slice("eslint/".length));
}

/** A finding when a rule setting is not `error` with the expected options. */
function looseSetting(
  label: string,
  value: unknown,
  options: string | undefined,
): readonly Finding[] {
  const setting = settingOf(value);
  if (setting.severity === "error" && setting.options === options) return [];
  return [loose(`${label}: ${describe(value, setting)}`)];
}

function pluginFindings(
  key: "plugins" | "jsPlugins",
  value: unknown,
  level: readonly string[],
): readonly Finding[] {
  const parsed = v.safeParse(STRINGS, value ?? []);
  if (!parsed.success) return [loose(`${key}: ${text(value)}`)];
  return level
    .filter((plugin) => !parsed.output.includes(plugin))
    .map((plugin) => loose(`${key}: missing ${plugin}`));
}

function categoryFindings(
  value: unknown,
  level: Readonly<Record<string, "error">>,
): readonly Finding[] {
  const parsed = v.safeParse(RECORD, value ?? {});
  if (!parsed.success) return [loose(`categories: ${text(value)}`)];
  return Object.keys(level).flatMap((name) => {
    const setting = parsed.output[name];
    if (setting === undefined) return [loose(`categories.${name}: missing`)];
    const severity = severityOf(setting);
    return severity === "error" ? [] : [loose(`categories.${name}: ${severity ?? text(setting)}`)];
  });
}

function ruleFindings(
  value: unknown,
  level: Readonly<Record<string, unknown>>,
  levelOptions: ReadonlyMap<string, string | undefined>,
): readonly Finding[] {
  const parsed = v.safeParse(RECORD, value ?? {});
  if (!parsed.success) return [loose(`rules: ${text(value)}`)];
  const names = Object.keys(parsed.output);
  const fromLevel = Object.keys(level).flatMap((name) => {
    const short = shortName(name);
    const missing = isPresent(name, names) ? [] : [loose(`rules.${short}: missing`)];
    const spellings = names.filter((other) => shortName(other) === short);
    return [
      ...missing,
      ...spellings.flatMap((other) =>
        looseSetting(`rules.${short}`, parsed.output[other], levelOptions.get(short)),
      ),
    ];
  });
  const extra = names
    .filter((name) => !levelOptions.has(shortName(name)))
    .flatMap((name) => looseSetting(`rules.${shortName(name)}`, parsed.output[name], undefined));
  return [...fromLevel, ...extra];
}

function patternFindings(label: string, value: unknown): readonly Finding[] {
  const parsed = v.safeParse(STRINGS, value);
  if (!parsed.success) return [loose(`${label}: ${text(value)}`)];
  return parsed.output.map((pattern) => loose(`${label}: ${pattern}`));
}

function livespecFindings(value: unknown): readonly Finding[] {
  const parsed = v.safeParse(RECORD, value ?? {});
  if (!parsed.success) return [loose(`settings.livespec: ${text(value)}`)];
  return Object.entries(parsed.output).flatMap(([key, setting]) =>
    key === "testFiles"
      ? patternFindings("settings.livespec.testFiles", setting)
      : [loose(`settings.livespec.${key}: ${text(setting)}`)],
  );
}

function settingsFindings(value: unknown): readonly Finding[] {
  const parsed = v.safeParse(RECORD, value ?? {});
  if (!parsed.success) return [loose(`settings: ${text(value)}`)];
  return Object.entries(parsed.output).flatMap(([key, setting]) =>
    key === "livespec" ? livespecFindings(setting) : [loose(`settings.${key}: ${text(setting)}`)],
  );
}

function testFilesOf(settings: unknown): readonly string[] {
  const root = v.safeParse(RECORD, settings);
  if (!root.success) return [];
  const livespec = v.safeParse(RECORD, root.output["livespec"]);
  if (!livespec.success) return [];
  const files = v.safeParse(STRINGS, livespec.output["testFiles"]);
  return files.success ? files.output : [];
}

function overrideRuleFindings(
  label: string,
  value: unknown,
  levelOptions: ReadonlyMap<string, string | undefined>,
): readonly Finding[] {
  const parsed = v.safeParse(RECORD, value);
  if (!parsed.success) return [loose(`overrides[${label}].rules: ${text(value)}`)];
  return Object.entries(parsed.output).flatMap(([name, setting]) => {
    const short = shortName(name);
    return looseSetting(`overrides[${label}].rules.${short}`, setting, levelOptions.get(short));
  });
}

/**
 * Whether an override pattern counts as test code: true when it holds a slash and, once a leading
 * `./` is removed, equals an entry of `testFiles`.
 */
function isTestOnly(pattern: string, testFiles: readonly string[]): boolean {
  if (!pattern.includes("/")) return false;
  const relative = pattern.startsWith("./") ? pattern.slice(2) : pattern;
  return testFiles.includes(relative);
}

function overrideFindings(
  item: unknown,
  testFiles: readonly string[],
  levelOptions: ReadonlyMap<string, string | undefined>,
): readonly Finding[] {
  const record = v.safeParse(RECORD, item);
  const files = v.safeParse(STRINGS, record.success ? record.output["files"] : undefined);
  if (!record.success || !files.success) return [loose(`overrides: ${text(item)}`)];
  const excluded = v.safeParse(STRINGS, record.output["excludeFiles"] ?? []);
  const except = excluded.success ? excluded.output.join(",") : "";
  const label = `${files.output.join(",")}${except === "" ? "" : ` except ${except}`}`;
  const exempt =
    files.output.length > 0 && files.output.every((file) => isTestOnly(file, testFiles));
  if (exempt) return [];
  const unknownKeys = Object.entries(record.output)
    .filter(([key]) => !OVERRIDE_KEYS.includes(key))
    .map(([key, setting]) => loose(`overrides[${label}].${key}: ${text(setting)}`));
  const malformed = excluded.success
    ? []
    : [loose(`overrides[${label}].excludeFiles: ${text(record.output["excludeFiles"])}`)];
  return [
    ...malformed,
    ...unknownKeys,
    ...overrideRuleFindings(label, record.output["rules"] ?? {}, levelOptions),
  ];
}

function overrideListFindings(
  value: unknown,
  testFiles: readonly string[],
  levelOptions: ReadonlyMap<string, string | undefined>,
): readonly Finding[] {
  const list = v.safeParse(v.array(v.unknown()), value ?? []);
  if (!list.success) return [loose(`overrides: ${text(value)}`)];
  return list.output.flatMap((item) => overrideFindings(item, testFiles, levelOptions));
}

/**
 * Findings for `.oxlintrc.json` that are looser than `level`: a rule off, weaker or with other
 * options, a missing plugin or category, any ignore or test pattern, an override for files
 * outside `testFiles` that relaxes a rule, and any key the checker does not know. `config` is
 * the parsed file; the result is empty when nothing is looser.
 */
export function lintConfigFindings(config: unknown, level: Level): readonly Finding[] {
  const parsed = v.safeParse(RECORD, config);
  if (!parsed.success)
    return [{ file: FILE, content: text(config), refusal: "it is not a JSON object" }];
  const record = parsed.output;
  const levelOptions = new Map<string, string | undefined>(
    Object.entries(level.rules).map(([name, setting]): [string, string | undefined] => [
      shortName(name),
      settingOf(setting).options,
    ]),
  );
  const unknownKeys = Object.entries(record)
    .filter(([key]) => !KNOWN_KEYS.includes(key))
    .map(([key, setting]) => loose(`${key}: ${text(setting)}`));
  return [
    ...pluginFindings("plugins", record["plugins"], level.plugins),
    ...pluginFindings("jsPlugins", record["jsPlugins"], level.jsPlugins),
    ...categoryFindings(record["categories"], level.categories),
    ...ruleFindings(record["rules"], level.rules, levelOptions),
    ...patternFindings("ignorePatterns", record["ignorePatterns"] ?? []),
    ...settingsFindings(record["settings"]),
    ...overrideListFindings(record["overrides"], testFilesOf(record["settings"]), levelOptions),
    ...unknownKeys,
  ];
}
