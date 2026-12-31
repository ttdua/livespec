import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const changesMigrations: ModuleMigrations = {
  module: "changes",
  migrations: {
    "202612190000_changes_create_tables": {
      up: async (trx) => {
        await sql`
          create table change (
            id text primary key,
            project_id text not null,
            name text not null,
            created_at integer not null,
            priority text not null,
            follow_up_of text,
            shaping_id text,
            context text not null,
            state text not null,
            version integer not null,
            idempotency_key text
          )
        `.execute(trx);
        await sql`
          create unique index change_name_unique on change (project_id, name)
        `.execute(trx);
        await sql`
          create unique index change_key_unique on change (project_id, idempotency_key)
        `.execute(trx);
        await sql`
          create table change_dependency (
            change_id text not null references change (id),
            depends_on text not null,
            primary key (change_id, depends_on)
          )
        `.execute(trx);
        await sql`
          create table change_step (
            change_id text not null references change (id),
            seq integer not null,
            kind text not null,
            at integer not null,
            actor text not null,
            phase_id text,
            phase_kind text,
            iteration integer,
            reason text,
            detail text,
            primary key (change_id, seq)
          )
        `.execute(trx);
        await sql`create index change_step_kind on change_step (kind)`.execute(trx);
        await sql`
          create table change_board (
            project_id text primary key,
            version integer not null
          )
        `.execute(trx);
      },
    },
    "202701100001_changes_document": {
      up: async (trx) => {
        await sql`
          create table change_document (
            change_id text primary key references change (id),
            problem text,
            scope text,
            out_of_scope text,
            design text,
            version integer not null,
            updated_at integer not null
          )
        `.execute(trx);
      },
    },
  },
};
