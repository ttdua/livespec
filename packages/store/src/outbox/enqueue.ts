import type { Transaction } from "kysely";
import type { Clock } from "../clock";
import type { OutboxTables } from "./schema";

/** An effect to store in the caller's transaction. */
export interface NewEffect {
  readonly kind: string;
  readonly idempotencyKey: string;
  /** Must be JSON-serialisable. */
  readonly payload: unknown;
}

/** Identity of a newly stored effect. */
export interface EnqueuedEffect {
  readonly id: number;
  readonly kind: string;
  readonly idempotencyKey: string;
}

/** `added: false` when the idempotency key already exists in any state. */
export type EnqueueResult =
  | { readonly added: true; readonly effect: EnqueuedEffect }
  | { readonly added: false };

/**
 * Stores a pending effect due now inside `trx`. Commit or roll back with the caller's writes.
 * Throws if the payload is not JSON-serialisable.
 * Calling this outside `transact` notifies no commit listener.
 */
export async function enqueueEffect(
  trx: Transaction<OutboxTables>,
  clock: Clock,
  effect: NewEffect,
): Promise<EnqueueResult> {
  // lib.d.ts types JSON.stringify as string, but it returns undefined for undefined/functions/symbols.
  const payload: unknown = JSON.stringify(effect.payload);
  if (typeof payload !== "string") {
    throw new TypeError(`Effect payload for "${effect.kind}" is not JSON-serialisable`);
  }
  const nowMs = clock.now().getTime();
  const row = await trx
    .insertInto("store_effects")
    .values({
      kind: effect.kind,
      idempotency_key: effect.idempotencyKey,
      payload,
      state: "pending",
      consecutive_failures: 0,
      next_attempt_at: nowMs,
      last_error: null,
      created_at: nowMs,
      updated_at: nowMs,
    })
    .onConflict((oc) => oc.column("idempotency_key").doNothing())
    .returning(["id", "kind", "idempotency_key"])
    .executeTakeFirst();
  if (row === undefined) return { added: false };
  return {
    added: true,
    effect: { id: row.id, kind: row.kind, idempotencyKey: row.idempotency_key },
  };
}
