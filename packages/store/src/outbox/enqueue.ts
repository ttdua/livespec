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

/** Identity of a newly stored or rearmed effect. */
export interface EnqueuedEffect {
  readonly id: number;
  readonly kind: string;
  readonly idempotencyKey: string;
}

/**
 * `added: false` when nothing changed: an enqueued key that exists in any state, or a rearmed
 * effect that is already pending.
 */
export type EnqueueResult =
  { readonly added: true; readonly effect: EnqueuedEffect } | { readonly added: false };

function pendingRow(clock: Clock, effect: NewEffect) {
  // lib.d.ts types JSON.stringify as string, but it returns undefined for undefined/functions/symbols.
  const payload: unknown = JSON.stringify(effect.payload);
  if (typeof payload !== "string") {
    throw new TypeError(`Effect payload for "${effect.kind}" is not JSON-serialisable`);
  }
  const nowMs = clock.now().getTime();
  return {
    kind: effect.kind,
    idempotency_key: effect.idempotencyKey,
    payload,
    state: "pending" as const,
    consecutive_failures: 0,
    next_attempt_at: nowMs,
    last_error: null,
    created_at: nowMs,
    updated_at: nowMs,
  };
}

function enqueueResult(
  row: { id: number; kind: string; idempotency_key: string } | undefined,
): EnqueueResult {
  if (row === undefined) return { added: false };
  return {
    added: true,
    effect: { id: row.id, kind: row.kind, idempotencyKey: row.idempotency_key },
  };
}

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
  const row = await trx
    .insertInto("store_effects")
    .values(pendingRow(clock, effect))
    .onConflict((oc) => oc.column("idempotency_key").doNothing())
    .returning(["id", "kind", "idempotency_key"])
    .executeTakeFirst();
  return enqueueResult(row);
}

/**
 * Stores the effect like `enqueueEffect`, or makes the stored one with its key pending and due now
 * with the given kind and payload, no failures and no last error. A pending effect stays unchanged.
 * Throws if the payload is not JSON-serialisable.
 * Calling this outside `transact` notifies no commit listener.
 */
export async function rearmEffect(
  trx: Transaction<OutboxTables>,
  clock: Clock,
  effect: NewEffect,
): Promise<EnqueueResult> {
  const values = pendingRow(clock, effect);
  const row = await trx
    .insertInto("store_effects")
    .values(values)
    .onConflict((oc) =>
      oc
        .column("idempotency_key")
        .doUpdateSet({
          kind: values.kind,
          payload: values.payload,
          state: values.state,
          consecutive_failures: values.consecutive_failures,
          next_attempt_at: values.next_attempt_at,
          last_error: values.last_error,
          updated_at: values.updated_at,
        })
        .where("store_effects.state", "!=", "pending"),
    )
    .returning(["id", "kind", "idempotency_key"])
    .executeTakeFirst();
  return enqueueResult(row);
}
