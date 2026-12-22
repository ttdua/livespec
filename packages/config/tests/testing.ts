import type { AppConfig } from "../src/app-config.ts";
import { defaults } from "../src/defaults.ts";
import { ConfigError } from "../src/errors.ts";
import type { ConfigFileStore } from "../src/file-store.ts";
import { patchConfigText, readConfigText } from "../src/file-text.ts";
import { deepFreeze } from "../src/freeze.ts";
import { createConfigSettings, type ConfigSettings } from "../src/settings/service.ts";

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

/** A frozen `AppConfig` of defaults (data dir `/tmp/livespec-test`, Linux) with overrides applied. */
export function testAppConfig(overrides: DeepPartial<AppConfig> = {}): AppConfig {
  const base = defaults("linux", "/tmp/livespec-test");
  return deepFreeze({
    dataDir: overrides.dataDir ?? base.dataDir,
    server: { ...base.server, ...overrides.server },
    storage: { ...base.storage, ...overrides.storage },
    telemetry: { ...base.telemetry, ...overrides.telemetry },
    log: { ...base.log, ...overrides.log },
    forge: { ...base.forge, ...overrides.forge },
    notifications: { ...base.notifications, ...overrides.notifications },
  });
}

/** A settings service over an in-memory file, with fixed argv, env and platform for tests. */
export function createTestConfigSettings(
  opts: {
    argv?: string[];
    env?: Record<string, string>;
    file?: string;
    platform?: NodeJS.Platform;
  } = {},
): { settings: ConfigSettings; store: ConfigFileStore & { text(): string } } {
  const store = createMemoryConfigFileStore(opts.file ?? "");
  const settings = createConfigSettings({
    input: {
      argv: opts.argv ?? [],
      env: { LIVESPEC_DATA_DIR: "/tmp/livespec-test", ...opts.env },
      platform: opts.platform ?? "linux",
      home: "/home/test",
    },
    store,
  });
  return { settings, store };
}

/** An in-memory `ConfigFileStore` over the same patch and validation logic as the file store. */
export function createMemoryConfigFileStore(initial = ""): ConfigFileStore & { text(): string } {
  let current = initial;
  return {
    text: () => current,
    async read() {
      const result = readConfigText(current);
      if (!result.ok) throw new ConfigError(result.error);
      return result.value;
    },
    async write(patchValues) {
      const patched = patchConfigText(current, patchValues);
      if (!patched.ok) throw new ConfigError(patched.error);
      current = patched.value;
    },
  };
}
