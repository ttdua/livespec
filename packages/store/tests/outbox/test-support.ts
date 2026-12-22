import type { LogFields, Logger } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Clock } from "../../src/clock";
import type { EffectState, OutboxTables } from "../../src/outbox/schema";

/** Test-only helpers; not exported from the package. */

export interface FakeClock extends Clock {
  advance(ms: number): void;
  nowMs(): number;
}

export function createFakeClock(startMs: number): FakeClock {
  let current = startMs;
  return {
    now: () => new Date(current),
    nowMs: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
}

export interface ManualScheduler {
  schedule(callback: () => void, delayMs: number): () => void;
  /** Runs and clears every scheduled callback. */
  fire(): void;
  readonly pending: readonly { readonly delayMs: number }[];
}

export function createManualScheduler(): ManualScheduler {
  let timers: { callback: () => void; delayMs: number }[] = [];
  return {
    schedule: (callback, delayMs) => {
      const timer = { callback, delayMs };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    fire: () => {
      const due = timers;
      timers = [];
      for (const timer of due) timer.callback();
    },
    get pending() {
      return timers;
    },
  };
}

export interface Deferred {
  readonly promise: Promise<void>;
  resolve(): void;
}

export function createDeferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

export interface InsertEffectRow {
  readonly kind: string;
  readonly key: string;
  readonly state: EffectState;
  readonly updatedAt: number;
  readonly payload?: string;
  readonly lastError?: string | null;
}

/** Inserts a `store_effects` row in any state; returns its id. */
export async function insertEffectRow(
  db: Kysely<OutboxTables>,
  row: InsertEffectRow,
): Promise<number> {
  const inserted = await db
    .insertInto("store_effects")
    .values({
      kind: row.kind,
      idempotency_key: row.key,
      payload: row.payload ?? '{"n":1}',
      state: row.state,
      consecutive_failures: 0,
      next_attempt_at: row.updatedAt,
      last_error: row.lastError ?? null,
      created_at: row.updatedAt,
      updated_at: row.updatedAt,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return inserted.id;
}

export interface RecordedLogLine {
  readonly level: "debug" | "info" | "warn" | "error";
  readonly msg: string;
  readonly fields: LogFields | undefined;
}

export interface RecordingLogger extends Logger {
  readonly lines: RecordedLogLine[];
}

export function createRecordingLogger(): RecordingLogger {
  const lines: RecordedLogLine[] = [];
  const at =
    (level: RecordedLogLine["level"]) =>
    (msg: string, fields?: LogFields): void => {
      lines.push({ level, msg, fields });
    };
  const logger: RecordingLogger = {
    lines,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}
