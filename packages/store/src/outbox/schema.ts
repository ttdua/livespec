import { sql, type Generated } from "kysely";
import type { ModuleMigrations } from "../migrations";

/**
 * Lifecycle of an effect. A `done` effect runs again only when rearmed; a `failed` one waits for
 * `retryFailed` or a rearm.
 */
export type EffectState = "pending" | "running" | "done" | "failed";

/** Row of `store_effects`, the transactional outbox. */
export interface StoreEffectsTable {
  id: Generated<number>;
  kind: string;
  idempotency_key: string;
  /** JSON text. */
  payload: string;
  state: EffectState;
  consecutive_failures: Generated<number>;
  /** Milliseconds since epoch. */
  next_attempt_at: number;
  last_error: Generated<string | null>;
  /** Milliseconds since epoch. */
  created_at: number;
  /** Milliseconds since epoch. */
  updated_at: number;
}

/** Database tables used by the outbox; compose them into a module's `Database` type. */
export interface OutboxTables {
  store_effects: StoreEffectsTable;
}

/** Migrations that create the effects outbox; always run before module migrations. */
export const storeMigrations: ModuleMigrations = {
  module: "store",
  migrations: {
    "202612070000_store_create_effects": {
      up: async (trx) => {
        await sql`
          create table store_effects (
            id integer primary key autoincrement,
            kind text not null,
            idempotency_key text not null unique,
            payload text not null,
            state text not null check (state in ('pending','running','done','failed')),
            consecutive_failures integer not null default 0,
            next_attempt_at integer not null,
            last_error text,
            created_at integer not null,
            updated_at integer not null
          )
        `.execute(trx);
        await sql`create index store_effects_due_idx on store_effects (state, next_attempt_at)`.execute(
          trx,
        );
      },
    },
  },
};
