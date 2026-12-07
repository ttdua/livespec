import { PROJECT_MODES, err, type Result } from "@livespec/contracts";
import { checkEnum, checkModel, isAbsolutePath, isObject, nonEmpty, type Obj } from "./fields.ts";
import { IssueCollector, invalidSettings, type InvalidSettings } from "./issues.ts";
import {
  DEPENDENCY_BLOCKS,
  PLAN_GATES,
  SPEC_CONCURRENCIES,
  type AppSettings,
  type AppSettingsPatch,
  type ProjectSettingsPatch,
} from "./values.ts";

type Check = (c: IssueCollector, path: string, value: unknown) => boolean;

const text: Check = (c, path, v) => {
  const good = nonEmpty(v);
  if (!good) c.at(path, "must be a non-empty string");
  return good;
};
const bool: Check = (c, path, v) => {
  const good = typeof v === "boolean";
  if (!good) c.at(path, "must be a boolean");
  return good;
};
const model: Check = (c, path, v) => checkModel(c, path, v) !== undefined;
const oneOf =
  (values: readonly string[]): Check =>
  (c, path, v) =>
    checkEnum(c, path, values, v);

const PROJECT_CHECKS: Readonly<Record<string, Check>> = {
  connection: text,
  orchestratorModel: model,
  mode: oneOf(PROJECT_MODES),
  frontier: bool,
  planGate: oneOf(PLAN_GATES),
  dependencyBlock: oneOf(DEPENDENCY_BLOCKS),
  specConcurrency: oneOf(SPEC_CONCURRENCIES),
  workflowPack: text,
};

export function validateProjectSettingsPatch(
  patch: unknown,
): Result<ProjectSettingsPatch, InvalidSettings> {
  if (!isObject(patch))
    return err(invalidSettings([{ path: "settings", message: "must be an object" }]));
  const c = new IssueCollector();
  for (const [key, value] of Object.entries(patch)) {
    const check = PROJECT_CHECKS[key];
    if (check === undefined) c.at(`settings.${key}`, "unknown setting");
    else check(c, `settings.${key}`, value);
  }
  return c.finish(patch as ProjectSettingsPatch);
}

const positiveInt = (c: IssueCollector, path: string, v: unknown): v is number => {
  const good = Number.isInteger(v) && (v as number) >= 1;
  if (!good) c.at(path, "must be a positive integer");
  return good;
};

function checkLimits(
  c: IssueCollector,
  raw: unknown,
  current: AppSettings,
): AppSettingsPatch["limits"] | undefined {
  if (!isObject(raw)) {
    c.at("settings.limits", "must be an object");
    return undefined;
  }
  const limits: Obj = raw;
  for (const key of Object.keys(limits)) {
    if (key !== "totalSessions" && key !== "shapingSessions") {
      c.at(`settings.limits.${key}`, "unknown setting");
    }
  }
  const totalOk =
    limits.totalSessions === undefined ||
    positiveInt(c, "settings.limits.totalSessions", limits.totalSessions);
  const shapingOk =
    limits.shapingSessions === undefined ||
    positiveInt(c, "settings.limits.shapingSessions", limits.shapingSessions);
  const total =
    totalOk && typeof limits.totalSessions === "number"
      ? limits.totalSessions
      : current.limits.totalSessions;
  if (shapingOk && typeof limits.shapingSessions === "number" && limits.shapingSessions > total) {
    c.at("settings.limits.shapingSessions", "must not exceed totalSessions");
  }
  return limits as AppSettingsPatch["limits"];
}

export function validateAppSettingsPatch(
  patch: unknown,
  current: AppSettings,
): Result<AppSettingsPatch, InvalidSettings> {
  if (!isObject(patch))
    return err(invalidSettings([{ path: "settings", message: "must be an object" }]));
  const c = new IssueCollector();
  for (const [key, value] of Object.entries(patch)) {
    if (key === "projectsRoot") {
      if (!isAbsolutePath(value)) c.at("settings.projectsRoot", "must be an absolute path");
    } else if (key === "limits") checkLimits(c, value, current);
    else c.at(`settings.${key}`, "unknown setting");
  }
  return c.finish(patch as AppSettingsPatch);
}
