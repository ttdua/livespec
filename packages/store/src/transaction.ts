import type { Kysely, Transaction } from "kysely";
import type { Clock } from "./clock";
import {
  enqueueEffect,
  type EnqueuedEffect,
  type EnqueueResult,
  type NewEffect,
} from "./outbox/enqueue";
import type { OutboxTables } from "./outbox/schema";
import { projectorsOf } from "./projectors";

/**
 * Handle passed to a unit of work. Use only `trx` inside the unit: the store has
 * one connection, so querying through the outer `db` inside a unit waits on the
 * open transaction and deadlocks.
 */
export interface UnitOfWork<DB, E> {
  readonly trx: Transaction<DB>;
  recordEvent(event: E): void;
  enqueueEffect(effect: NewEffect): Promise<EnqueueResult>;
}

/** Value, events and newly added effects of a committed unit. */
export interface TransactResult<T, E> {
  readonly value: T;
  readonly events: readonly E[];
  readonly enqueuedEffects: readonly EnqueuedEffect[];
}

/**
 * Runs `work` in one immediate transaction. Events and newly added effects are
 * returned only after commit; any thrown error rolls everything back and propagates.
 * Callers annotate the unit parameter or pass `E` explicitly; otherwise `E` is `unknown`.
 */
export async function transact<DB extends OutboxTables, E, T>(
  db: Kysely<DB>,
  clock: Clock,
  work: (uow: UnitOfWork<DB, E>) => Promise<T>,
): Promise<TransactResult<T, E>> {
  return db.transaction().execute(async (trx) => {
    const events: E[] = [];
    const enqueuedEffects: EnqueuedEffect[] = [];
    const uow: UnitOfWork<DB, E> = {
      trx,
      recordEvent: (event) => {
        events.push(event);
      },
      enqueueEffect: async (effect) => {
        const result = await enqueueEffect(
          // Kysely cannot relate a generic Transaction<DB> to Transaction<OutboxTables>; DB extends OutboxTables.
          trx as unknown as Transaction<OutboxTables>,
          clock,
          effect,
        );
        if (result.added) enqueuedEffects.push(result.effect);
        return result;
      },
    };
    const value = await work(uow);
    if (events.length > 0) {
      for (const projector of projectorsOf<DB, E>(db)) await projector.project(trx, events);
    }
    return { value, events, enqueuedEffects };
  });
}
