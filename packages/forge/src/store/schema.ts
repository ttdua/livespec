import { sql } from "kysely";
import type { ModuleMigrations } from "@livespec/store";
import type { ForgeKind } from "../domain/account.ts";

/** Row of `forge_connections`. Holds no token by design. */
export interface ForgeConnectionsTable {
  ref: string;
  forge: ForgeKind;
  host: string;
  user: string;
  tea_login: string | null;
  base_url: string | null;
  /** Milliseconds since epoch. */
  created_at: number;
  /** JSON `ScopeReport`; null exactly when `scope_checked_at` is null. */
  scope_report: string | null;
  /** Milliseconds since epoch of the stored report. */
  scope_checked_at: number | null;
}

export interface ForgeTables {
  forge_connections: ForgeConnectionsTable;
}

export const forgeMigrations: ModuleMigrations = {
  module: "forge",
  migrations: {
    "202612070100_forge_create_connections": {
      up: async (trx) => {
        await sql`
          create table forge_connections (
            ref text primary key,
            forge text not null check (forge in ('github','gitea')),
            host text not null,
            user text not null,
            tea_login text,
            base_url text,
            created_at integer not null
          )
        `.execute(trx);
      },
    },
    "202612160000_forge_add_scope_report": {
      up: async (trx) => {
        await sql`
          alter table forge_connections add column scope_report text
        `.execute(trx);
        await sql`
          alter table forge_connections add column scope_checked_at integer
            check ((scope_report is null) = (scope_checked_at is null))
        `.execute(trx);
      },
    },
  },
};
