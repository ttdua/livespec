import type { Logger } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Clock } from "../clock";
import { defaultScheduler, type Scheduler } from "./dispatch-loop";
import type { OutboxTables } from "./schema";

export const OUTBOX_RETENTION_INTERVAL_MS = 86_400_000;
const DAY_MS = 86_400_000;

/**
 * Replaces the payload of `done` effects last updated before `beforeMs` with the JSON text `null`
 * and clears their last error. Rows and idempotency keys stay, so a pruned key still blocks re-enqueueing.
 * Returns the number of pruned rows.
 */
export async function pruneDoneEffects(
  db: Kysely<OutboxTables>,
  beforeMs: number,
): Promise<number> {
  const result = await db
    .updateTable("store_effects")
    .set({ payload: "null", last_error: null })
    .where("state", "=", "done")
    .where("updated_at", "<", beforeMs)
    .where("payload", "<>", "null")
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
}

/** Daily task pruning old `done` effects by the current retention setting. */
export interface OutboxRetention {
  /** Prunes once; rejects when the retention is invalid or the database fails. */
  run(): Promise<number>;
  start(): void;
  stop(): Promise<void>;
  settled(): Promise<void>;
}

export interface OutboxRetentionDeps {
  db: Kysely<OutboxTables>;
  clock: Clock;
  /** Read on every run, so a changed setting applies at the next run. */
  retentionDays: () => Promise<number>;
  logger: Logger;
  scheduler?: Scheduler;
}

export function createOutboxRetention(deps: OutboxRetentionDeps): OutboxRetention {
  const scheduler = deps.scheduler ?? defaultScheduler;
  let stopped = false;
  let cancelTimer: (() => void) | undefined;
  let inProgress: Promise<void> | undefined;

  async function run(): Promise<number> {
    const days = await deps.retentionDays();
    if (!Number.isInteger(days) || days < 1) {
      throw new RangeError(`outbox retention must be a whole number of days, got ${days}`);
    }
    return pruneDoneEffects(deps.db, deps.clock.now().getTime() - days * DAY_MS);
  }

  async function guarded(): Promise<void> {
    try {
      const pruned = await run();
      deps.logger.info("outbox retention finished", { pruned });
    } catch (error) {
      deps.logger.warn("outbox retention failed", {
        error: error instanceof Error ? error.name : "unknown",
      });
    } finally {
      if (!stopped) cancelTimer = scheduler.schedule(tick, OUTBOX_RETENTION_INTERVAL_MS);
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
    else cancelTimer = scheduler.schedule(tick, OUTBOX_RETENTION_INTERVAL_MS);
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
      for (let current = inProgress; current !== undefined; current = inProgress) await current;
    },
  };
}
