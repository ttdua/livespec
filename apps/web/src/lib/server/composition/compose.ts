import { join } from "node:path";
import type { AppConfig } from "@livespec/config";
import { systemClock, systemIdGenerator, noopTracer } from "@livespec/contracts/system";
import type { Scope } from "@livespec/di";
import { createFileLogger, type FileLogger } from "@livespec/logging";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import {
  createForwardingLogger,
  startDaemonTelemetry,
  telemetrySettings,
  type DaemonTelemetry,
  type SentryBunModule,
} from "@livespec/telemetry";
import type { AppDatabase, Store } from "./tokens.ts";
import { wireApp } from "./wire.ts";

/**
 * Opens the real adapters from `config` and wires them; closes what was opened on failure.
 * Telemetry starts only when `telemetry.dsn` is set; otherwise no Sentry module is loaded.
 */
export async function composeApp(
  config: AppConfig,
  deps: { err?: (m: string) => void; loadSentry?: () => Promise<SentryBunModule> } = {},
): Promise<Scope> {
  const err = deps.err ?? console.error;
  const settings = telemetrySettings(config);
  let telemetry: DaemonTelemetry | undefined;
  let store: Store | undefined;
  try {
    if (settings !== undefined) {
      try {
        telemetry = await startDaemonTelemetry(settings, { load: deps.loadSentry });
      } catch (error) {
        err(
          `livespec: telemetry disabled: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    store = openStore<AppDatabase>(config.storage.databasePath, {
      busyTimeoutMs: config.storage.busyTimeoutMs,
    });
    await migrateToLatest(store, [storeMigrations]);
    const file = openFileLogger(config, err);
    const logger =
      telemetry === undefined
        ? file
        : createForwardingLogger(file, telemetry.api, {
            logs: config.telemetry.logs,
            level: config.log.level,
          });
    return wireApp({
      store,
      clock: systemClock,
      ids: systemIdGenerator,
      logger,
      tracer: noopTracer,
      telemetry,
    });
  } catch (error) {
    // Closing is best effort: the original error is what the caller needs.
    await telemetry?.close().catch(() => undefined);
    await store?.destroy().catch(() => undefined);
    throw error;
  }
}

/** The local file logger; the first write failure is reported once through `err`. */
function openFileLogger(config: AppConfig, err: (m: string) => void): FileLogger {
  let reported = false;
  return createFileLogger({
    dir: join(config.dataDir, "logs"),
    level: config.log.level,
    clock: systemClock,
    onError: (error) => {
      if (reported) return;
      reported = true;
      err(`livespec: log write failed: ${error instanceof Error ? error.message : String(error)}`);
    },
  });
}
