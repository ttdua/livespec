import {
  createConfigFileStore,
  createConfigSettings,
  type ConfigSettings,
  type ProcessInput,
} from "@livespec/config";
import { join } from "node:path";

/**
 * The `config.toml` settings service, created on first use: the constructor throws only for an
 * invalid env or argv, which `loadAppConfig` already refused for the same `input` at start.
 */
export function lazyConfigSettings(input: ProcessInput, dataDir: string): ConfigSettings {
  let settings: ConfigSettings | undefined;
  const get = (): ConfigSettings =>
    (settings ??= createConfigSettings({
      input,
      store: createConfigFileStore(join(dataDir, "config.toml")),
    }));
  return {
    readSettingsView: () => get().readSettingsView(),
    writeSettings: (patch) => get().writeSettings(patch),
  };
}
