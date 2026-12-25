import type { Kysely } from "kysely";
import { backoffDelayMs, MAX_CONSECUTIVE_FAILURES, type BackoffPolicy } from "./backoff";
import type { OutboxTables } from "./schema";

export interface ClaimedEffect {
  readonly id: number;
  readonly kind: string;
  readonly idempotencyKey: string;
  /** JSON text. */
  readonly payload: string;
}

type Db = Kysely<OutboxTables>;

/** Moves the oldest due pending effect to `running` and returns it. */
export async function claimNextDue(db: Db, nowMs: number): Promise<ClaimedEffect | undefined> {
  return db.transaction().execute(async (trx) => {
    const next = await trx
      .selectFrom("store_effects")
      .select(["id", "kind", "idempotency_key", "payload"])
      .where("state", "=", "pending")
      .where("next_attempt_at", "<=", nowMs)
      .orderBy("next_attempt_at")
      .orderBy("id")
      .limit(1)
      .executeTakeFirst();
    if (next === undefined) return undefined;
    const claimed = await trx
      .updateTable("store_effects")
      .set({ state: "running", updated_at: nowMs })
      .where("id", "=", next.id)
      .where("state", "=", "pending")
      .executeTakeFirst();
    if (claimed.numUpdatedRows === 0n) return undefined;
    return {
      id: next.id,
      kind: next.kind,
      idempotencyKey: next.idempotency_key,
      payload: next.payload,
    };
  });
}

/** Marks a `running` effect `done`; one rearmed during its run is left as it is. */
export async function markDone(db: Db, id: number, nowMs: number): Promise<void> {
  await db
    .updateTable("store_effects")
    .set({ state: "done", consecutive_failures: 0, last_error: null, updated_at: nowMs })
    .where("id", "=", id)
    .where("state", "=", "running")
    .execute();
}

/**
 * Counts the failure; the effect becomes `failed` at the limit, else `pending` after a backoff.
 * An effect no longer `running` was rearmed during its run: nothing is written or counted.
 */
export async function recordFailure(
  db: Db,
  id: number,
  message: string,
  nowMs: number,
  policy: BackoffPolicy,
): Promise<{ failed: boolean; consecutiveFailures: number }> {
  return db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom("store_effects")
      .select(["state", "consecutive_failures"])
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    if (current.state !== "running") return { failed: false, consecutiveFailures: 0 };
    const consecutiveFailures = current.consecutive_failures + 1;
    const failed = consecutiveFailures >= MAX_CONSECUTIVE_FAILURES;
    await trx
      .updateTable("store_effects")
      .set({
        state: failed ? "failed" : "pending",
        consecutive_failures: consecutiveFailures,
        last_error: message,
        next_attempt_at: failed ? undefined : nowMs + backoffDelayMs(consecutiveFailures, policy),
        updated_at: nowMs,
      })
      .where("id", "=", id)
      .execute();
    return { failed, consecutiveFailures };
  });
}

/** Returns effects interrupted mid-run to `pending`; returns how many. */
export async function resetRunning(db: Db, nowMs: number): Promise<number> {
  const result = await db
    .updateTable("store_effects")
    .set({ state: "pending", updated_at: nowMs })
    .where("state", "=", "running")
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
}

/** Makes a `failed` effect pending and due now with a zero failure count. */
export async function resetFailed(db: Db, id: number, nowMs: number): Promise<boolean> {
  const result = await db
    .updateTable("store_effects")
    .set({ state: "pending", consecutive_failures: 0, next_attempt_at: nowMs, updated_at: nowMs })
    .where("id", "=", id)
    .where("state", "=", "failed")
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}

export async function earliestPendingDueAt(db: Db): Promise<number | undefined> {
  const row = await db
    .selectFrom("store_effects")
    .select((eb) => eb.fn.min("next_attempt_at").as("due"))
    .where("state", "=", "pending")
    .executeTakeFirst();
  return row?.due ?? undefined;
}
