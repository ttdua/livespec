import { join } from "node:path";
import type { Kysely } from "kysely";
import type { AppConfig } from "@livespec/config";
import { systemClock, systemIdGenerator, noopTracer } from "@livespec/contracts/system";
import type { Scope } from "@livespec/di";
import { createFileLogger } from "@livespec/logging";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import type { AppDatabase } from "./tokens.ts";
import { wireApp } from "./wire.ts";

/** Opens the real adapters from `config` and wires them; closes what was opened on failure. */
export async function composeApp(
  config: AppConfig,
  deps: { err?: (m: string) => void } = {},
): Promise<Scope> {
  const err = deps.err ?? console.error;
  let store: Kysely<AppDatabase> | undefined;
  try {
    store = openStore<AppDatabase>(config.storage.databasePath, {
      busyTimeoutMs: config.storage.busyTimeoutMs,
    });
    await migrateToLatest(store, [storeMigrations]);
    let reported = false;
    const logger = createFileLogger({
      dir: join(config.dataDir, "logs"),
      level: config.log.level,
      clock: systemClock,
      onError: (error) => {
        if (reported) return;
        reported = true;
        err(
          `livespec: log write failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    });
    return wireApp({
      store,
      clock: systemClock,
      ids: systemIdGenerator,
      logger,
      tracer: noopTracer,
    });
  } catch (error) {
    // Closing is best effort: the original error is what the caller needs.
    await store?.destroy().catch(() => undefined);
    throw error;
  }
}
