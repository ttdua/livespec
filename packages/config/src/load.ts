import { join } from "node:path";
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

/** Builds the frozen `AppConfig`; throws `ConfigError` listing every invalid value. */
export async function loadAppConfig(input: ProcessInput): Promise<AppConfig> {
  const dataDir = resolveDataDir(input.env, input.platform, input.home);
  const text = await readConfigFile(join(dataDir, "config.toml"));

  const issues: ConfigIssue[] = [];
  const file = parseConfigToml(text);
  const env = readEnv(input.env);
  const argv = readArgv(input.argv);
  if (!file.ok) issues.push(...file.error);
  if (!env.ok) issues.push(...env.error);
  if (!argv.ok) issues.push(...argv.error);
  if (!file.ok || !env.ok || !argv.ok) throw new ConfigError(issues);

  const argvSettings: PartialSettings = { server: { ...argv.value } };
  const merged = merge(
    defaults(input.platform, dataDir),
    fileToSettings(file.value.values),
    env.value,
    argvSettings,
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
