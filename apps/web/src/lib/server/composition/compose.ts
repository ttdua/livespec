import { join } from "node:path";
import type { AppConfig } from "@livespec/config";
import {
  createEventBus,
  systemClock,
  systemIdGenerator,
  noopTracer,
} from "@livespec/contracts/system";
import type { Scope } from "@livespec/di";
import {
  createGhCli,
  createGiteaProbe,
  createGithubScopes,
  createKnownTokens,
  createTeaLogins,
  forgeMigrations,
  type ForgeAdapters,
  type KnownTokens,
} from "@livespec/forge";
import { createFileLogger } from "@livespec/logging";
import { projectsMigrations } from "@livespec/projects";
import { GitCli } from "@livespec/repo-git";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { ensureDataDir } from "../daemon/data-dir.ts";
import { AppSettingsToken, type AppDatabase, type Store } from "./tokens.ts";
import { wireApp } from "./wire.ts";

/** Identity of merge commits the app creates itself; agents commit with their own. */
const APP_GIT_IDENTITY = {
  GIT_AUTHOR_NAME: "livespec",
  GIT_AUTHOR_EMAIL: "livespec@localhost",
  GIT_COMMITTER_NAME: "livespec",
  GIT_COMMITTER_EMAIL: "livespec@localhost",
};

/** Creates the data directory, opens the real adapters from `config`, wires them and ensures app settings for `home`; closes what was opened on failure. */
export async function composeApp(
  config: AppConfig,
  deps: {
    home: string;
    err?: (m: string) => void;
    forge?: (config: AppConfig, knownTokens: KnownTokens) => ForgeAdapters;
  },
): Promise<Scope> {
  const err = deps.err ?? console.error;
  let store: Store | undefined;
  try {
    await ensureDataDir(config.dataDir);
    store = openStore<AppDatabase>(config.storage.databasePath, {
      busyTimeoutMs: config.storage.busyTimeoutMs,
    });
    await migrateToLatest(store, [storeMigrations, forgeMigrations, projectsMigrations]);
    const knownTokens = createKnownTokens();
    const forge = deps.forge?.(config, knownTokens) ?? {
      gh: createGhCli({ knownTokens }),
      tea: createTeaLogins(config.forge.teaConfigPaths),
      githubScopes: createGithubScopes(),
      giteaProbe: createGiteaProbe(),
      knownTokens,
    };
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
    const scope = wireApp({
      store,
      clock: systemClock,
      ids: systemIdGenerator,
      bus: createEventBus(),
      logger,
      tracer: noopTracer,
      forge,
      git: new GitCli({ env: APP_GIT_IDENTITY }),
    });
    store = undefined; // the scope owns it now
    try {
      await scope.resolve(AppSettingsToken).ensure(deps.home);
    } catch (error) {
      await scope.dispose().catch(() => undefined);
      throw error;
    }
    return scope;
  } catch (error) {
    // Closing is best effort: the original error is what the caller needs.
    await store?.destroy().catch(() => undefined);
    throw error;
  }
}
