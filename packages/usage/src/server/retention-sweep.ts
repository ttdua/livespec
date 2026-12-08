import type { Scheduler } from "@livespec/store";
import type { Kysely } from "kysely";
import {
  createFactRepository,
  SettingsRepository,
  SqliteUsage,
  type UsageTables,
} from "../store/index.ts";
import { validateUsageSettings } from "../domain/settings.ts";
import type { UsageDeps } from "./deps.ts";

export const SWEEP_INTERVAL_MS = 86_400_000;
const DAY_MS = 86_400_000;

export type RetentionSweep = {
  run(): Promise<{ records: number; facts: number }>;
  start(): void;
  stop(): Promise<void>;
  settled(): Promise<void>;
};

export type RetentionSweepDeps = UsageDeps & {
  scheduler?: Scheduler;
  /** test hook: replaces the settings source */
  settings?: Pick<SettingsRepository, "get">;
  /** test hook */
  beforeDelete?: () => Promise<void>;
};

const defaultScheduler: Scheduler = {
  schedule(callback, delayMs) {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};

export function createRetentionSweep(deps: RetentionSweepDeps): RetentionSweep {
  const scheduler = deps.scheduler ?? defaultScheduler;
  const settings = deps.settings ?? new SettingsRepository(deps.db);
  let stopped = false;
  let cancelTimer: (() => void) | undefined;
  let inProgress: Promise<void> | undefined;

  async function run(): Promise<{ records: number; facts: number }> {
    const { value } = await settings.get(deps.clock.now());
    const checked = validateUsageSettings(value);
    if (!checked.ok) {
      deps.logger.warn("usage retention sweep skipped: stored retention is invalid", {
        retentionDays: value.retentionDays,
      });
      return { records: 0, facts: 0 };
    }
    await deps.beforeDelete?.();
    const cutoff = new Date(deps.clock.now().getTime() - value.retentionDays * DAY_MS);
    return deps.db.transaction().execute(async (trx) => {
      // The transaction only adds outbox tables to the usage ones; the repositories use the latter.
      const handle = trx as unknown as Kysely<UsageTables>;
      return {
        records: await new SqliteUsage(handle).deleteBefore(cutoff),
        facts: await createFactRepository(handle).deleteBefore(cutoff),
      };
    });
  }

  async function guarded(): Promise<void> {
    try {
      const removed = await run();
      deps.logger.info("usage retention sweep finished", removed);
    } catch (error) {
      deps.logger.warn("usage retention sweep failed", { error: String(error) });
    } finally {
      if (!stopped) cancelTimer = scheduler.schedule(tick, SWEEP_INTERVAL_MS);
    }
  }

  /** Marks the run in progress synchronously; its `finally` clears the mark after rescheduling. */
  function begin(): void {
    const current = guarded().finally(() => {
      if (inProgress === current) inProgress = undefined;
    });
    inProgress = current;
  }

  function tick(): void {
    cancelTimer = undefined;
    if (stopped) return;
    if (inProgress === undefined) begin();
    else cancelTimer = scheduler.schedule(tick, SWEEP_INTERVAL_MS); // a run is still going: try again later
  }

  return {
    run,
    start() {
      stopped = false;
      if (inProgress === undefined && cancelTimer === undefined) begin();
    },
    async stop() {
      stopped = true;
      cancelTimer?.();
      cancelTimer = undefined;
      await inProgress;
    },
    async settled() {
      while (inProgress !== undefined) await inProgress;
    },
  };
}
