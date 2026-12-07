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
  (draft[section] as Record<string, Scalar>)[prop] = value;
}

/** Per field: argv, then env, then file, then default. A relative database path resolves against the data dir. */
export function merge(
  base: AppConfig,
  file: PartialSettings,
  env: PartialSettings,
  argv: PartialSettings,
): AppConfig {
  const layers = [argv, env, file];
  const draft = draftOf(base);
  for (const field of FIELDS) {
    const value = pick(field.prop, field.section, layers);
    if (value !== undefined) setField(draft, field.section, field.prop, value);
  }
  if (!isAbsolute(draft.storage.databasePath)) {
    draft.storage.databasePath = resolve(base.dataDir, draft.storage.databasePath);
  }
  return { dataDir: base.dataDir, ...draft };
}
