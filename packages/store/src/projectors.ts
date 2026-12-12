import type { Kysely, Transaction } from "kysely";

/** Runs inside a unit's transaction, before commit, over the events the unit recorded. */
export interface Projector<DB, E> {
  readonly name: string;
  project(trx: Transaction<DB>, events: readonly E[]): Promise<void>;
}

// Per database handle. Projector<DB, E> is contravariant in DB and E, so projectors of different
// handles share no common Projector type; entries are stored as `unknown` and restored on read.
const attached = new WeakMap<object, unknown[]>();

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
  const list = attached.get(db) ?? [];
  // `attachProjectors` is the only writer and infers DB from the same handle. TypeScript has no
  // map type whose value type depends on each key's type parameter.
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- heterogeneous WeakMap keyed by db handle
  return [...list] as readonly Projector<DB, E>[];
}
