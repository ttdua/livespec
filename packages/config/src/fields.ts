import * as v from "valibot";
import { err, ok, type Result } from "@livespec/contracts";
import { isOneOf } from "@livespec/contracts";
import type { Scalar, Section } from "./app-config.ts";

type ScalarSchema = v.GenericSchema<unknown, Scalar>;

export type Field = {
  readonly section: Section;
  /** Key in `AppConfig[section]`. */
  readonly prop: string;
  /** Key in `config.toml`; absent for environment-only settings. */
  readonly fileKey?: string;
  /** Public setting name; set iff `fileKey` is set. Secret DSN is `_dsn`. */
  readonly name?: SettingField;
  /** Secret values are never exposed by the settings view. */
  readonly secret: boolean;
  readonly env: string;
  /** Validates a typed value (file source). */
  readonly schema: ScalarSchema;
  /** Strict coercion for env and argv strings; the error is a fixed message. */
  readonly fromString: (raw: string) => Result<Scalar, string>;
  /** Fixed rule text used in issues; never includes the value. */
  readonly rule: string;
};

/** Dotted path used in issues: the file key, or the prop for env-only fields. */
export function fieldPath(field: Field): string {
  return `${field.section}.${field.fileKey ?? field.prop}`;
}

/** Names a setting in the settings view and in settings patches. */
const SETTING_NAMES = [
  "port",
  "open",
  "databasePath",
  "busyTimeoutMs",
  "_dsn",
  "environment",
  "release",
  "tracesSampleRate",
  "logs",
  "level",
  "teaConfig",
  "desktop",
] as const;

export type SettingField = (typeof SETTING_NAMES)[number];

type Spec = {
  section: Section;
  prop: string;
  fileKey?: string;
  env: string;
  schema: ScalarSchema;
  rule: string;
  coerce: (raw: string) => unknown;
  secret?: boolean;
};

const INTEGER = /^\d+$/;
const DECIMAL = /^(\d+(\.\d+)?|\.\d+)$/;

const asString = (raw: string): unknown => raw;
const asInteger = (raw: string): unknown => (INTEGER.test(raw) ? Number(raw) : undefined);
const asDecimal = (raw: string): unknown => (DECIMAL.test(raw) ? Number(raw) : undefined);
const asBoolean = (raw: string): unknown =>
  raw === "true" || raw === "1" ? true : raw === "false" || raw === "0" ? false : undefined;

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

const nonEmpty = v.pipe(v.string(), v.nonEmpty());
const integer = (min: number, max = Number.MAX_SAFE_INTEGER): ScalarSchema =>
  v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));

function define(spec: Spec): Field {
  const { coerce, secret, ...rest } = spec;
  const candidate = `${secret === true ? "_" : ""}${spec.prop}`;
  return {
    ...rest,
    ...(spec.fileKey !== undefined && isOneOf(SETTING_NAMES, candidate) ? { name: candidate } : {}),
    secret: secret ?? false,
    fromString(raw) {
      const parsed = v.safeParse(spec.schema, coerce(raw));
      return parsed.success ? ok(parsed.output) : err(spec.rule);
    },
  };
}

const text = (section: Section, prop: string, fileKey: string | undefined, env: string): Spec => ({
  section,
  prop,
  ...(fileKey !== undefined ? { fileKey } : {}),
  env,
  schema: nonEmpty,
  rule: "must be a non-empty string",
  coerce: asString,
});

const SPECS: readonly Spec[] = [
  {
    section: "server",
    prop: "port",
    fileKey: "port",
    env: "LIVESPEC_PORT",
    schema: integer(1, 65535),
    rule: "must be an integer from 1 to 65535",
    coerce: asInteger,
  },
  {
    section: "server",
    prop: "open",
    fileKey: "open",
    env: "LIVESPEC_OPEN",
    schema: v.boolean(),
    rule: "must be a boolean",
    coerce: asBoolean,
  },
  text("server", "browser", undefined, "LIVESPEC_BROWSER"),
  text("storage", "databasePath", "database_path", "LIVESPEC_STORAGE_DATABASE_PATH"),
  {
    section: "storage",
    prop: "busyTimeoutMs",
    fileKey: "busy_timeout_ms",
    env: "LIVESPEC_STORAGE_BUSY_TIMEOUT_MS",
    schema: integer(5000),
    rule: "must be an integer of at least 5000",
    coerce: asInteger,
  },
  {
    section: "telemetry",
    prop: "dsn",
    fileKey: "dsn",
    env: "LIVESPEC_TELEMETRY_DSN",
    schema: v.pipe(v.string(), v.check(isHttpUrl)),
    rule: "must be an http or https URL",
    coerce: asString,
    secret: true,
  },
  text("telemetry", "environment", "environment", "LIVESPEC_TELEMETRY_ENVIRONMENT"),
  text("telemetry", "release", "release", "LIVESPEC_TELEMETRY_RELEASE"),
  {
    section: "telemetry",
    prop: "tracesSampleRate",
    fileKey: "traces_sample_rate",
    env: "LIVESPEC_TELEMETRY_TRACES_SAMPLE_RATE",
    schema: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
    rule: "must be between 0 and 1",
    coerce: asDecimal,
  },
  {
    section: "telemetry",
    prop: "logs",
    fileKey: "logs",
    env: "LIVESPEC_TELEMETRY_LOGS",
    schema: v.boolean(),
    rule: "must be a boolean",
    coerce: asBoolean,
  },
  {
    section: "log",
    prop: "level",
    fileKey: "level",
    env: "LIVESPEC_LOG_LEVEL",
    schema: v.picklist(["debug", "info", "warn", "error"]),
    rule: "must be one of debug, info, warn, error",
    coerce: asString,
  },
  text("forge", "teaConfig", "tea_config", "LIVESPEC_FORGE_TEA_CONFIG"),
  {
    section: "notifications",
    prop: "desktop",
    fileKey: "desktop",
    env: "LIVESPEC_NOTIFICATIONS_DESKTOP",
    schema: v.boolean(),
    rule: "must be a boolean",
    coerce: asBoolean,
  },
];

export const FIELDS: readonly Field[] = SPECS.map(define);

/** Settings names in field-table order. */
export const SETTING_FIELDS: readonly SettingField[] = FIELDS.flatMap((f) =>
  f.name ? [f.name] : [],
);
