import { PROJECT_MODES, err, type Result } from "@livespec/contracts";
import { checkEnum, checkModel, isAbsolutePath, isObject, nonEmpty } from "./fields.ts";
import { IssueCollector, invalidSettings, type InvalidSettings } from "./issues.ts";
import {
  DEPENDENCY_BLOCKS,
  PLAN_GATES,
  SPEC_CONCURRENCIES,
  type AppSettings,
  type AppSettingsPatch,
  type ProjectSettings,
  type ProjectSettingsPatch,
} from "./values.ts";

/** Returns the validated value, or `undefined` after reporting an issue. */
type Check = (c: IssueCollector, path: string, value: unknown) => unknown;

const text: Check = (c, path, v) => {
  if (nonEmpty(v)) return v;
  c.at(path, "must be a non-empty string");
  return undefined;
};
const bool: Check = (c, path, v) => {
  if (typeof v === "boolean") return v;
  c.at(path, "must be a boolean");
  return undefined;
};
const model: Check = (c, path, v) => checkModel(c, path, v);
const oneOf =
  (values: readonly string[]): Check =>
  (c, path, v) =>
    checkEnum(c, path, values, v) ? v : undefined;
const positiveInt: Check = (c, path, v) => {
  if (typeof v === "number" && Number.isInteger(v) && v >= 1) return v;
  c.at(path, "must be a positive integer");
  return undefined;
};

// A Map, not an object literal: lookups never reach Object.prototype.
const PROJECT_CHECKS: ReadonlyMap<string, Check> = new Map<string, Check>([
  ["connection", text],
  ["orchestratorModel", model],
  ["mode", oneOf(PROJECT_MODES)],
  ["frontier", bool],
  ["planGate", oneOf(PLAN_GATES)],
  ["dependencyBlock", oneOf(DEPENDENCY_BLOCKS)],
  ["specConcurrency", oneOf(SPEC_CONCURRENCIES)],
  ["workflowPack", text],
]);

const LIMIT_CHECKS: ReadonlyMap<string, Check> = new Map<string, Check>([
  ["totalSessions", positiveInt],
  ["shapingSessions", positiveInt],
]);

const notObject = () => err(invalidSettings([{ path: "settings", message: "must be an object" }]));

/** Checks every own key of `raw` against `checks`; returns the validated entries. */
function checkEntries(
  c: IssueCollector,
  prefix: string,
  raw: Readonly<Record<string, unknown>>,
  checks: ReadonlyMap<string, Check>,
): Record<string, unknown> {
  const out: [string, unknown][] = [];
  for (const [key, value] of Object.entries(raw)) {
    const check = checks.get(key);
    if (check === undefined) {
      c.at(`${prefix}.${key}`, "unknown setting");
      continue;
    }
    const checked = check(c, `${prefix}.${key}`, value);
    if (checked !== undefined) out.push([key, checked]);
  }
  return Object.fromEntries(out);
}

export function validateProjectSettingsPatch(
  patch: unknown,
): Result<ProjectSettingsPatch, InvalidSettings> {
  if (!isObject(patch)) return notObject();
  const c = new IssueCollector();
  const checked = checkEntries(c, "settings", patch, PROJECT_CHECKS);
  return c.finish(checked as ProjectSettingsPatch);
}

const SHAPING_PATH = "settings.limits.shapingSessions";

function checkShapingWithinTotal(c: IssueCollector, shaping: unknown, total: unknown): void {
  if (typeof shaping === "number" && typeof total === "number" && shaping > total) {
    c.at(SHAPING_PATH, "must not exceed totalSessions");
  }
}

function checkRoot(c: IssueCollector, value: unknown): string | undefined {
  if (isAbsolutePath(value)) return value;
  c.at("settings.projectsRoot", "must be an absolute path");
  return undefined;
}

function checkLimits(
  c: IssueCollector,
  raw: unknown,
  current: AppSettings,
): NonNullable<AppSettingsPatch["limits"]> | undefined {
  if (!isObject(raw)) {
    c.at("settings.limits", "must be an object");
    return undefined;
  }
  const limits = checkEntries(c, "settings.limits", raw, LIMIT_CHECKS) as NonNullable<
    AppSettingsPatch["limits"]
  >;
  const bothValid = !c.issues.some((i) => i.path.startsWith("settings.limits."));
  if (bothValid) {
    checkShapingWithinTotal(
      c,
      limits.shapingSessions ?? current.limits.shapingSessions,
      limits.totalSessions ?? current.limits.totalSessions,
    );
  }
  return limits;
}

export function validateAppSettingsPatch(
  patch: unknown,
  current: AppSettings,
): Result<AppSettingsPatch, InvalidSettings> {
  if (!isObject(patch)) return notObject();
  const c = new IssueCollector();
  const out: AppSettingsPatch = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "projectsRoot") {
      const root = checkRoot(c, value);
      if (root !== undefined) out.projectsRoot = root;
    } else if (key === "limits") {
      const limits = checkLimits(c, value, current);
      if (limits !== undefined) out.limits = limits;
    } else c.at(`settings.${key}`, "unknown setting");
  }
  return c.finish(out);
}

function requireKeys(c: IssueCollector, prefix: string, raw: object, keys: Iterable<string>): void {
  for (const key of keys) {
    if (!Object.hasOwn(raw, key)) c.at(`${prefix}.${key}`, "required");
  }
}

/** Validates a complete stored value: the patch checks plus every key present. */
export function validateProjectSettings(value: unknown): Result<ProjectSettings, InvalidSettings> {
  if (!isObject(value)) return notObject();
  const c = new IssueCollector();
  const checked = checkEntries(c, "settings", value, PROJECT_CHECKS);
  requireKeys(c, "settings", value, PROJECT_CHECKS.keys());
  return c.finish(checked as ProjectSettings);
}

export function validateAppSettings(value: unknown): Result<AppSettings, InvalidSettings> {
  if (!isObject(value)) return notObject();
  const c = new IssueCollector();
  for (const key of Object.keys(value)) {
    if (key !== "projectsRoot" && key !== "limits") c.at(`settings.${key}`, "unknown setting");
  }
  const root = value["projectsRoot"];
  if (!Object.hasOwn(value, "projectsRoot")) c.at("settings.projectsRoot", "required");
  else checkRoot(c, root);
  const rawLimits = value["limits"];
  let limits: Record<string, unknown> = {};
  if (!Object.hasOwn(value, "limits")) c.at("settings.limits", "required");
  else if (!isObject(rawLimits)) c.at("settings.limits", "must be an object");
  else {
    limits = checkEntries(c, "settings.limits", rawLimits, LIMIT_CHECKS);
    requireKeys(c, "settings.limits", rawLimits, LIMIT_CHECKS.keys());
    checkShapingWithinTotal(c, limits["shapingSessions"], limits["totalSessions"]);
  }
  return c.finish({ projectsRoot: root, limits } as AppSettings);
}
