import { join } from "node:path";
import type { Result } from "@livespec/contracts";
import type { AppConfig, PartialSettings, ProcessInput } from "./app-config.ts";
import { resolveDataDir } from "./data-dir.ts";
import { defaults } from "./defaults.ts";
import { ConfigError, type ConfigIssue } from "./errors.ts";
import { deepFreeze } from "./freeze.ts";
import { fileToSettings, merge } from "./merge.ts";
import { readConfigFile } from "./read-file.ts";
import { readArgv } from "./sources/argv.ts";
import { resolveTeaConfigPaths } from "./tea-paths.ts";
import { readEnv } from "./sources/env.ts";
import { parseConfigToml } from "./sources/toml.ts";

/** The process-level layers: the data dir, then env and argv. Throws `ConfigError` for an invalid data dir. */
export function readProcessLayers(input: ProcessInput): {
  dataDir: string;
  env: Result<PartialSettings, ConfigIssue[]>;
  argv: Result<PartialSettings, ConfigIssue[]>;
} {
  const dataDir = resolveDataDir(input.env, input.platform, input.home);
  const argv = readArgv(input.argv);
  return {
    dataDir,
    env: readEnv(input.env),
    argv: argv.ok ? { ok: true, value: { server: { ...argv.value } } } : argv,
  };
}

/** Builds the frozen `AppConfig`; throws `ConfigError` listing every invalid value. */
export async function loadAppConfig(input: ProcessInput): Promise<AppConfig> {
  const layers = readProcessLayers(input);
  const { dataDir } = layers;
  const text = await readConfigFile(join(dataDir, "config.toml"));

  const issues: ConfigIssue[] = [];
  const file = parseConfigToml(text);
  if (!file.ok) issues.push(...file.error);
  if (!layers.env.ok) issues.push(...layers.env.error);
  if (!layers.argv.ok) issues.push(...layers.argv.error);
  if (!file.ok || !layers.env.ok || !layers.argv.ok) throw new ConfigError(issues);

  const merged = merge(
    defaults(input.platform, dataDir),
    fileToSettings(file.value.values),
    layers.env.value,
    layers.argv.value,
  );
  const teaConfigPaths = resolveTeaConfigPaths({
    teaConfig: merged.forge.teaConfig,
    dataDir,
    env: input.env,
    platform: input.platform,
    home: input.home,
  });
  return deepFreeze({ ...merged, forge: { ...merged.forge, teaConfigPaths } });
}
