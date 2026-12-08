import { join } from "node:path";
import type { AppConfig, ProcessInput } from "./app-config.ts";
import { defaults } from "./defaults.ts";
import { ConfigError, type ConfigIssue } from "./errors.ts";
import { deepFreeze } from "./freeze.ts";
import { fileToSettings, merge } from "./merge.ts";
import { readConfigFile } from "./read-file.ts";
import { resolveTeaConfigPaths } from "./tea-paths.ts";
import { parseConfigToml } from "./sources/toml.ts";
import { readProcessLayers } from "./process-layers.ts";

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
