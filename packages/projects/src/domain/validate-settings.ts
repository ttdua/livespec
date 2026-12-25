import {
  EMPTY_TIERS,
  PROJECT_MODES,
  err,
  isRecord,
  ok,
  type ModelRef,
  type Result,
} from "@livespec/contracts";
import { checkEnum, checkModel, isAbsolutePath, nonEmpty } from "./fields.ts";
import { IssueCollector, invalidSettings, type InvalidSettings } from "./issues.ts";
import {
  DEFAULT_OUTBOX_RETENTION_DAYS,
  DEPENDENCY_BLOCKS,
  OUTBOX_RETENTION_CHOICES,
  PLAN_GATES,
  SPEC_CONCURRENCIES,
  type AppSettings,
  type AppSettingsPatch,
  type OutboxRetentionDays,
  type ProjectSettings,
  type ProjectSettingsPatch,
} from "./values.ts";
import { checkWritableFolders } from "./writable-folders.ts";

/** Returns the validated value, or `undefined` after reporting an issue. */
type Check<V> = (c: IssueCollector, path: string, value: unknown) => V | undefined;
/** Checks one raw value and stores the result on the draft when it is valid. */
type Apply<D> = (c: IssueCollector, path: string, value: unknown, out: D) => void;

const text: Check<string> = (c, path, v) => {
  if (nonEmpty(v)) return v;
  c.at(path, "must be a non-empty string");
  return undefined;
};
const bool: Check<boolean> = (c, path, v) => {
  if (typeof v === "boolean") return v;
  c.at(path, "must be a boolean");
  return undefined;
};
const model: Check<ModelRef> = (c, path, v) => checkModel(c, path, v);
const oneOf =
  <const T extends readonly string[]>(values: T): Check<T[number]> =>
  (c, path, v) =>
    checkEnum(c, path, values, v) ? v : undefined;
const RETENTION_CHOICES_TEXT = OUTBOX_RETENTION_CHOICES.slice(0, -1).join(", ");
const RETENTION_MESSAGE = `must be ${RETENTION_CHOICES_TEXT} or ${OUTBOX_RETENTION_CHOICES.at(-1)}`;
const retention: Check<OutboxRetentionDays> = (c, path, v) => {
  for (const days of OUTBOX_RETENTION_CHOICES) if (v === days) return days;
  c.at(path, RETENTION_MESSAGE);
  return undefined;
};
const positiveInt: Check<number> = (c, path, v) => {
  if (typeof v === "number" && Number.isInteger(v) && v >= 1) return v;
  c.at(path, "must be a positive integer");
  return undefined;
};

type Mutable<T> = { -readonly [K in keyof T]?: T[K] };
type ProjectDraft = Mutable<ProjectSettings>;
type LimitsDraft = { totalSessions?: number; shapingSessions?: number };

const fieldOf =
  <D>() =>
  <K extends keyof D & string>(key: K, check: Check<D[K]>): [string, Apply<D>] => [
    key,
    (c, path, value, out) => {
      const checked = check(c, path, value);
      if (checked !== undefined) out[key] = checked;
    },
  ];
const projectField = fieldOf<ProjectDraft>();
const limitField = fieldOf<LimitsDraft>();

// A Map, not an object literal: lookups never reach Object.prototype.
const PROJECT_CHECKS: ReadonlyMap<string, Apply<ProjectDraft>> = new Map([
  projectField("connection", text),
  projectField("orchestratorModel", model),
  projectField("mode", oneOf(PROJECT_MODES)),
  projectField("frontier", bool),
  projectField("emptyTier", oneOf(EMPTY_TIERS)),
  projectField("planGate", oneOf(PLAN_GATES)),
  projectField("dependencyBlock", oneOf(DEPENDENCY_BLOCKS)),
  projectField("specConcurrency", oneOf(SPEC_CONCURRENCIES)),
  projectField("workflowPack", text),
  projectField("writableFolders", checkWritableFolders),
]);

/** Settings a stored row may omit because it was written before they existed. */
const LATER_SETTINGS: ReadonlySet<string> = new Set(["writableFolders"]);

const LIMIT_CHECKS: ReadonlyMap<string, Apply<LimitsDraft>> = new Map([
  limitField("totalSessions", positiveInt),
  limitField("shapingSessions", positiveInt),
]);

const notObject = () => err(invalidSettings([{ path: "settings", message: "must be an object" }]));

/** Checks every own key of `raw` against `checks`; returns the validated entries. */
function checkEntries<D>(
  c: IssueCollector,
  prefix: string,
  raw: Readonly<Record<string, unknown>>,
  checks: ReadonlyMap<string, Apply<D>>,
  out: D,
): D {
  for (const [key, value] of Object.entries(raw)) {
    const check = checks.get(key);
    if (check === undefined) c.at(`${prefix}.${key}`, "unknown setting");
    else check(c, `${prefix}.${key}`, value, out);
  }
  return out;
}

export function validateProjectSettingsPatch(
  patch: unknown,
): Result<ProjectSettingsPatch, InvalidSettings> {
  if (!isRecord(patch)) return notObject();
  const c = new IssueCollector();
  return c.finish(checkEntries(c, "settings", patch, PROJECT_CHECKS, {}));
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
  if (!isRecord(raw)) {
    c.at("settings.limits", "must be an object");
    return undefined;
  }
  const limits = checkEntries<LimitsDraft>(c, "settings.limits", raw, LIMIT_CHECKS, {});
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
  if (!isRecord(patch)) return notObject();
  const c = new IssueCollector();
  const out: AppSettingsPatch = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "projectsRoot") {
      const root = checkRoot(c, value);
      if (root !== undefined) out.projectsRoot = root;
    } else if (key === "limits") {
      const limits = checkLimits(c, value, current);
      if (limits !== undefined) out.limits = limits;
    } else if (key === "reviewerIndependence") {
      const independence = bool(c, "settings.reviewerIndependence", value);
      if (independence !== undefined) out.reviewerIndependence = independence;
    } else if (key === "outboxRetentionDays") {
      const days = retention(c, "settings.outboxRetentionDays", value);
      if (days !== undefined) out.outboxRetentionDays = days;
    } else c.at(`settings.${key}`, "unknown setting");
  }
  return c.finish(out);
}

function requireKeys(c: IssueCollector, prefix: string, raw: object, keys: Iterable<string>): void {
  for (const key of keys) {
    if (!Object.hasOwn(raw, key)) c.at(`${prefix}.${key}`, "required");
  }
}

/** A stored app settings row written before reviewerIndependence existed omits it; it reads as false. */
function checkIndependence(c: IssueCollector, raw: Record<string, unknown>): boolean | undefined {
  if (!Object.hasOwn(raw, "reviewerIndependence")) return false;
  return bool(c, "settings.reviewerIndependence", raw["reviewerIndependence"]);
}

/** A stored app settings value written before the retention setting existed omits it; it reads as the default. */
function checkRetention(
  c: IssueCollector,
  raw: Record<string, unknown>,
): OutboxRetentionDays | undefined {
  if (!Object.hasOwn(raw, "outboxRetentionDays")) return DEFAULT_OUTBOX_RETENTION_DAYS;
  return retention(c, "settings.outboxRetentionDays", raw["outboxRetentionDays"]);
}

/**
 * Reads a stored project settings value written before `emptyTier` existed: `allowTierDown`
 * `true` reads as `down`, `false` or missing as `up`. A value that holds `emptyTier` is returned
 * as is; a value that holds both, or a non-boolean `allowTierDown`, is left for the checks to refuse.
 */
function upgraded(raw: Record<string, unknown>): Record<string, unknown> {
  if (Object.hasOwn(raw, "emptyTier")) return raw;
  const flag = raw["allowTierDown"];
  if (typeof flag !== "boolean") return { ...raw, emptyTier: "up" };
  const { allowTierDown: _replaced, ...rest } = raw;
  return { ...rest, emptyTier: flag ? "down" : "up" };
}

/** Validates a complete stored value: the patch checks plus every key present. */
export function validateProjectSettings(value: unknown): Result<ProjectSettings, InvalidSettings> {
  if (!isRecord(value)) return notObject();
  const c = new IssueCollector();
  const current = upgraded(value);
  const checked = checkEntries<ProjectDraft>(c, "settings", current, PROJECT_CHECKS, {});
  requireKeys(
    c,
    "settings",
    current,
    [...PROJECT_CHECKS.keys()].filter((key) => !LATER_SETTINGS.has(key)),
  );
  const { writableFolders = [] } = checked;
  const { connection, orchestratorModel, mode, frontier, emptyTier, planGate } = checked;
  const { dependencyBlock, specConcurrency, workflowPack } = checked;
  // A field is undefined only after an issue was reported (invalid or missing), so one branch covers both.
  if (
    c.issues.length > 0 ||
    connection === undefined ||
    orchestratorModel === undefined ||
    mode === undefined ||
    frontier === undefined ||
    emptyTier === undefined ||
    planGate === undefined ||
    dependencyBlock === undefined ||
    specConcurrency === undefined ||
    workflowPack === undefined
  ) {
    return err(invalidSettings(c.issues));
  }
  return ok({
    connection,
    orchestratorModel,
    mode,
    frontier,
    emptyTier,
    planGate,
    dependencyBlock,
    specConcurrency,
    workflowPack,
    writableFolders,
  });
}

const APP_SETTING_KEYS: ReadonlySet<string> = new Set([
  "projectsRoot",
  "limits",
  "reviewerIndependence",
  "outboxRetentionDays",
]);

export function validateAppSettings(value: unknown): Result<AppSettings, InvalidSettings> {
  if (!isRecord(value)) return notObject();
  const c = new IssueCollector();
  for (const key of Object.keys(value)) {
    if (!APP_SETTING_KEYS.has(key)) c.at(`settings.${key}`, "unknown setting");
  }
  const root = Object.hasOwn(value, "projectsRoot")
    ? checkRoot(c, value["projectsRoot"])
    : undefined;
  if (!Object.hasOwn(value, "projectsRoot")) c.at("settings.projectsRoot", "required");
  const rawLimits = value["limits"];
  const limits: LimitsDraft = {};
  if (!Object.hasOwn(value, "limits")) c.at("settings.limits", "required");
  else if (!isRecord(rawLimits)) c.at("settings.limits", "must be an object");
  else {
    checkEntries(c, "settings.limits", rawLimits, LIMIT_CHECKS, limits);
    requireKeys(c, "settings.limits", rawLimits, LIMIT_CHECKS.keys());
    checkShapingWithinTotal(c, limits.shapingSessions, limits.totalSessions);
  }
  const reviewerIndependence = checkIndependence(c, value);
  const outboxRetentionDays = checkRetention(c, value);
  const { totalSessions, shapingSessions } = limits;
  // A field is undefined only after an issue was reported (invalid or missing), so one branch covers both.
  if (
    c.issues.length > 0 ||
    root === undefined ||
    totalSessions === undefined ||
    shapingSessions === undefined ||
    reviewerIndependence === undefined ||
    outboxRetentionDays === undefined
  ) {
    return err(invalidSettings(c.issues));
  }
  return ok({
    projectsRoot: root,
    limits: { totalSessions, shapingSessions },
    reviewerIndependence,
    outboxRetentionDays,
  });
}
