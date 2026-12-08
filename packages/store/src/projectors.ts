import type { Kysely, Transaction } from "kysely";

/** Runs inside a unit's transaction, before commit, over the events the unit recorded. */
export interface Projector<DB, E> {
  readonly name: string;
  project(trx: Transaction<DB>, events: readonly E[]): Promise<void>;
}

// Per database handle; the store is heterogeneous, so entries are `any`-typed.
// oxlint-disable-next-line typescript/no-explicit-any
const attached = new WeakMap<object, Projector<any, any>[]>();

/** Appends `projectors` to the handle's list. `DB` is inferred from `db` only. */
export function attachProjectors<DB, E>(
  db: Kysely<DB>,
  projectors: readonly Projector<NoInfer<DB>, E>[],
): void {
  const list = attached.get(db) ?? [];
  list.push(...projectors);
  attached.set(db, list);
}

/** Snapshot of the projectors attached to `db`, in attach order. */
export function projectorsOf<DB, E>(db: Kysely<DB>): readonly Projector<DB, E>[] {
  // The store holds `any`-typed projectors; attachProjectors guarantees they match this handle's DB.
  return [...(attached.get(db) ?? [])] as readonly Projector<DB, E>[];
}
