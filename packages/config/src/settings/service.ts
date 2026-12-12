import { err, ok, type Result } from "@livespec/contracts";
import type { ConfigPatch, PartialSettings, ProcessInput } from "../app-config.ts";
import { defaults } from "../defaults.ts";
import { ConfigError, type ConfigIssue } from "../errors.ts";
import type { ConfigFileStore } from "../file-store.ts";
import { readProcessLayers } from "../process-layers.ts";
import { fileToSettings } from "../merge.ts";
import { buildSettingsView } from "./view.ts";
import { toConfigPatch } from "./patch.ts";
import { toSettingsIssues } from "./issues.ts";
import type { SettingsIssue, SettingsView } from "./types.ts";

export interface ConfigSettings {
  readSettingsView(): Promise<SettingsView>;
  writeSettings(
    patch: Readonly<Record<string, unknown>>,
  ): Promise<Result<SettingsView, readonly SettingsIssue[]>>;
}

const isEmpty = (patch: ConfigPatch): boolean => Object.keys(patch).length === 0;

/** Creates the settings service; throws `ConfigError` when the env or argv layer is invalid. */
export function createConfigSettings(deps: {
  input: ProcessInput;
  store: ConfigFileStore;
}): ConfigSettings {
  const { input, store } = deps;
  const layers = readProcessLayers(input);
  if (!layers.env.ok || !layers.argv.ok) {
    const issues: ConfigIssue[] = [
      ...(layers.env.ok ? [] : layers.env.error),
      ...(layers.argv.ok ? [] : layers.argv.error),
    ];
    throw new ConfigError(issues);
  }

  const base = defaults(input.platform, layers.dataDir);
  const processLayers = { env: layers.env.value, argv: layers.argv.value };

  async function readSettingsView(): Promise<SettingsView> {
    const file: PartialSettings = fileToSettings(await store.read());
    return buildSettingsView({ ...processLayers, file }, base);
  }

  async function writeSettings(patch: Readonly<Record<string, unknown>>) {
    let view: SettingsView;
    try {
      view = await readSettingsView();
    } catch (error) {
      if (error instanceof ConfigError) return err(toSettingsIssues(error.issues));
      throw error;
    }
    const configPatch = toConfigPatch(patch, view);
    if (!configPatch.ok) return err(configPatch.error);
    if (!isEmpty(configPatch.value)) {
      try {
        await store.write(configPatch.value);
      } catch (error) {
        if (error instanceof ConfigError) return err(toSettingsIssues(error.issues));
        throw error;
      }
    }
    return ok(await readSettingsView());
  }

  return { readSettingsView, writeSettings };
}
