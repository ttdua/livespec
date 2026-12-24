import type { AppEvent } from "@livespec/contracts";
import type { Kysely, Transaction } from "kysely";
import type { Clock } from "./clock";
import { notifyCommit } from "./commit-listeners";
import {
  enqueueEffect,
  type EnqueuedEffect,
  type EnqueueResult,
  type NewEffect,
  rearmEffect,
} from "./outbox/enqueue";
import type { OutboxTables } from "./outbox/schema";
import { projectorsOf } from "./projectors";

/**
 * Handle passed to a unit of work. Use only `trx` inside the unit: the store has
 * one connection, so querying through the outer `db` inside a unit waits on the
 * open transaction and deadlocks.
 * `enqueueEffect` stores an effect under a new key only; `rearmEffect` also makes a stored effect
 * that is not pending run again.
 */
export interface UnitOfWork<DB, E> {
  readonly trx: Transaction<DB>;
  recordEvent(event: E): void;
  recordAppEvent(event: AppEvent): void;
  enqueueEffect(effect: NewEffect): Promise<EnqueueResult>;
  rearmEffect(effect: NewEffect): Promise<EnqueueResult>;
}

/** Value, domain events, app events and newly added or rearmed effects of a committed unit. */
export interface TransactResult<T, E> {
  readonly value: T;
  readonly events: readonly E[];
  readonly appEvents: readonly AppEvent[];
  readonly enqueuedEffects: readonly EnqueuedEffect[];
}

/**
 * Runs `work` in one immediate transaction. Domain events, app events (separate list; projectors never see them) and newly added or rearmed effects are
 * returned only after commit; any thrown error rolls everything back and propagates.
 * After commit, listeners from `attachCommitListener` are told of newly added or rearmed effects; their errors never fail the unit.
 * Listeners run before the caller publishes the returned events.
 * Callers annotate the unit parameter or pass `E` explicitly; otherwise `E` is `unknown`.
 */
export async function transact<DB extends OutboxTables, E, T>(
  db: Kysely<DB>,
  clock: Clock,
  work: (uow: UnitOfWork<DB, E>) => Promise<T>,
): Promise<TransactResult<T, E>> {
  const committed = await db.transaction().execute(async (trx) => {
    const events: E[] = [];
    const appEvents: AppEvent[] = [];
    const enqueuedEffects: EnqueuedEffect[] = [];
    const writeEffect = async (
      write: typeof enqueueEffect,
      effect: NewEffect,
    ): Promise<EnqueueResult> => {
      const result = await write(
        // `transact` is generic over DB, and Kysely's Transaction<DB> is built on conditional types,
        // so TypeScript cannot relate the unresolved `DB extends OutboxTables` to OutboxTables
        // (tsc: "Type 'Transaction<DB>' is not assignable to type 'Transaction<OutboxTables>'").
        // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- unresolved generic DB vs OutboxTables in Kysely's conditional types
        trx as unknown as Transaction<OutboxTables>,
        clock,
        effect,
      );
      if (result.added) enqueuedEffects.push(result.effect);
      return result;
    };
    const uow: UnitOfWork<DB, E> = {
      trx,
      recordEvent: (event) => {
        events.push(event);
      },
      recordAppEvent: (event) => {
        appEvents.push(event);
      },
      enqueueEffect: (effect) => writeEffect(enqueueEffect, effect),
      rearmEffect: (effect) => writeEffect(rearmEffect, effect),
    };
    const value = await work(uow);
    if (events.length > 0) {
      for (const projector of projectorsOf<DB, E>(db)) await projector.project(trx, events);
    }
    return { value, events, appEvents, enqueuedEffects };
  });
  if (committed.enqueuedEffects.length > 0) notifyCommit(db, committed.enqueuedEffects);
  return committed;
}
