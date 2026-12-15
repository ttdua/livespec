import { join } from "node:path";
import type { AppConfig } from "./app-config.ts";

/** Defaults; `browser` depends on the platform and `databasePath` on the data dir. */
export function defaults(platform: NodeJS.Platform, dataDir: string): AppConfig {
  return {
    dataDir,
    server: { port: undefined, open: true, browser: platform === "darwin" ? "open" : "xdg-open" },
    storage: { databasePath: join(dataDir, "livespec.db"), busyTimeoutMs: 5000 },
    telemetry: {
      dsn: undefined,
      environment: "production",
      release: undefined,
      tracesSampleRate: 1,
      logs: true,
    },
    log: { level: "info" },
    forge: { teaConfig: undefined, teaConfigPaths: [] },
    notifications: { desktop: true },
  };
}
