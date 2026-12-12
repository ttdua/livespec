import { isAbsolute, resolve } from "node:path";
import type {
  AppConfig,
  ConfigFileValues,
  PartialSettings,
  Scalar,
  Section,
} from "./app-config.ts";
import { FIELDS, type Field } from "./fields.ts";

/** Where a setting's effective value comes from. */
export type SettingSource = "argv" | "env" | "file" | "default";

/** Settings layers above the defaults, keyed by prop. */
export type SettingLayers = {
  argv: PartialSettings;
  env: PartialSettings;
  file: PartialSettings;
};

/** Converts file-key (snake_case) values to prop-keyed settings. */
export function fileToSettings(values: ConfigFileValues): PartialSettings {
  const settings: PartialSettings = {};
  for (const field of FIELDS) {
    if (field.fileKey === undefined) continue;
    const value = values[field.section]?.[field.fileKey];
    if (value === undefined) continue;
    (settings[field.section] ??= {})[field.prop] = value;
  }
  return settings;
}

const isScalar = (value: unknown): value is Scalar =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";

const LAYER_ORDER = ["argv", "env", "file"] as const;

/** Effective value of one field: argv, then env, then file, then the base default. */
export function resolveSetting(
  field: Field,
  layers: SettingLayers,
  base: AppConfig,
): { value: Scalar | undefined; source: SettingSource } {
  for (const name of LAYER_ORDER) {
    const value = layers[name][field.section]?.[field.prop];
    if (value !== undefined) return { value, source: name };
  }
  const table: Readonly<Record<string, unknown>> = base[field.section];
  const value = table[field.prop];
  return { value: isScalar(value) ? value : undefined, source: "default" };
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Draft = { [S in Section]: Mutable<AppConfig[S]> };

function draftOf(base: AppConfig): Draft {
  return {
    server: { ...base.server },
    storage: { ...base.storage },
    telemetry: { ...base.telemetry },
    log: { ...base.log },
    forge: { ...base.forge },
  };
}

function setField(draft: Draft, section: Section, prop: string, value: Scalar): void {
  // `prop` comes from the FIELDS table, which names real keys of `AppConfig[section]`.
  const table: Record<string, unknown> = draft[section];
  table[prop] = value;
}

/** Per field: argv, then env, then file, then default. A relative database path resolves against the data dir. */
export function merge(
  base: AppConfig,
  file: PartialSettings,
  env: PartialSettings,
  argv: PartialSettings,
): AppConfig {
  const layers: SettingLayers = { argv, env, file };
  const draft = draftOf(base);
  for (const field of FIELDS) {
    const { value } = resolveSetting(field, layers, base);
    if (value !== undefined) setField(draft, field.section, field.prop, value);
  }
  if (!isAbsolute(draft.storage.databasePath)) {
    draft.storage.databasePath = resolve(base.dataDir, draft.storage.databasePath);
  }
  return { dataDir: base.dataDir, ...draft };
}
