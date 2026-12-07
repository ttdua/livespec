import type { AppConfig } from "./app-config.ts";
import { defaults } from "./defaults.ts";
import { deepFreeze } from "./freeze.ts";

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** A frozen `AppConfig` of defaults (data dir `/tmp/livespec-test`, Linux) with overrides applied. */
export function testAppConfig(overrides: DeepPartial<AppConfig> = {}): AppConfig {
  const base = defaults("linux", "/tmp/livespec-test");
  return deepFreeze({
    dataDir: overrides.dataDir ?? base.dataDir,
    server: { ...base.server, ...overrides.server },
    storage: { ...base.storage, ...overrides.storage },
    telemetry: { ...base.telemetry, ...overrides.telemetry },
    log: { ...base.log, ...overrides.log },
  });
}
