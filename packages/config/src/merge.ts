import { isAbsolute, resolve } from "node:path";
import type {
  AppConfig,
  ConfigFileValues,
  PartialSettings,
  Scalar,
  Section,
} from "./app-config.ts";
import { FIELDS } from "./fields.ts";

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

function pick(
  prop: string,
  section: Section,
  layers: readonly PartialSettings[],
): Scalar | undefined {
  for (const layer of layers) {
    const value = layer[section]?.[prop];
    if (value !== undefined) return value;
  }
  return undefined;
}

/** Per field: argv, then env, then file, then default. A relative database path resolves against the data dir. */
export function merge(
  base: AppConfig,
  file: PartialSettings,
  env: PartialSettings,
  argv: PartialSettings,
): AppConfig {
  const layers = [argv, env, file];
  const result: Record<string, Record<string, unknown>> = {
    server: { ...base.server },
    storage: { ...base.storage },
    telemetry: { ...base.telemetry },
    log: { ...base.log },
  };
  for (const field of FIELDS) {
    const value = pick(field.prop, field.section, layers);
    if (value !== undefined) result[field.section]![field.prop] = value;
  }
  const storage = result.storage as { databasePath: string };
  if (!isAbsolute(storage.databasePath)) {
    storage.databasePath = resolve(base.dataDir, storage.databasePath);
  }
  return { dataDir: base.dataDir, ...result } as AppConfig;
}
