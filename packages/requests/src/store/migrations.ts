import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const requestsMigrations: ModuleMigrations = {
  module: "requests",
  migrations: {
    "202612210000_requests_create_tables": {
      up: async (trx) => {
        await sql`
          create table request (
            id text primary key,
            project_id text not null,
            kind text not null,
            subject_kind text not null,
            change_id text,
            unit_id text,
            shaping_id text,
            origin text not null,
            phase_id text,
            iteration integer,
            asker text,
            content text not null,
            state text not null,
            is_open integer not null,
            awaiting_revision integer not null,
            blocking integer not null,
            round integer not null,
            revision integer not null,
            version integer not null,
            opened_at integer not null,
            idempotency_key text
          )
        `.execute(trx);
        await sql`
          create unique index request_key_unique on request (project_id, idempotency_key)
        `.execute(trx);
        await sql`create index request_open on request (project_id, is_open)`.execute(trx);
        await sql`
          create index request_gate on request (change_id, kind, phase_id, iteration)
        `.execute(trx);
        await sql`create index request_shaping on request (shaping_id)`.execute(trx);
        await sql`
          create table request_round (
            request_id text not null references request (id),
            round integer not null,
            content text not null,
            outcome text not null,
            notes text,
            comments text,
            at integer,
            primary key (request_id, round)
          )
        `.execute(trx);
        await sql`
          create table request_message (
            request_id text not null references request (id),
            seq integer not null,
            author text not null,
            text text not null,
            at integer not null,
            primary key (request_id, seq)
          )
        `.execute(trx);
      },
    },
  },
};
