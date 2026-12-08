import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const usageMigrations: ModuleMigrations = {
  module: "usage",
  migrations: {
    "202612100100_usage_create_tables": {
      up: async (trx) => {
        await sql`
          create table usage_records (
            id text primary key,
            at integer not null,
            project_id text not null,
            shaping_id text,
            change_id text,
            unit_id text,
            session_id text,
            role text not null,
            phase_kind text,
            agent_id text,
            model_id text not null,
            tier text,
            effort text,
            input integer not null check (input >= 0),
            output integer not null check (output >= 0),
            cache_read integer not null check (cache_read >= 0),
            cache_write integer not null check (cache_write >= 0),
            duration_ms integer not null check (duration_ms >= 0),
            decider_entry text
          )
        `.execute(trx);
        await sql`create index usage_records_project_at on usage_records (project_id, at)`.execute(
          trx,
        );
        await sql`create index usage_records_change_at on usage_records (change_id, at)`.execute(
          trx,
        );
        await sql`create index usage_records_session_at on usage_records (session_id, at)`.execute(
          trx,
        );
        await sql`create index usage_records_at on usage_records (at)`.execute(trx);
        await sql`
          create table usage_change_events (
            event_id text primary key,
            project_id text not null,
            change_id text not null,
            kind text not null,
            phase_kind text,
            at integer not null
          )
        `.execute(trx);
        await sql`
          create index usage_change_events_project_at on usage_change_events (project_id, at)
        `.execute(trx);
        await sql`
          create index usage_change_events_change on usage_change_events (change_id)
        `.execute(trx);
        await sql`
          create table usage_requests (
            request_id text primary key,
            opened_event_id text not null,
            project_id text not null,
            change_id text,
            kind text not null,
            opened_at integer not null,
            answered_at integer
          )
        `.execute(trx);
        await sql`
          create index usage_requests_project_opened on usage_requests (project_id, opened_at)
        `.execute(trx);
        await sql`
          create table usage_reviews (
            event_id text primary key,
            project_id text not null,
            change_id text not null,
            unit_id text,
            phase_kind text not null,
            persona text,
            round integer not null,
            findings integer not null,
            at integer not null
          )
        `.execute(trx);
        await sql`
          create index usage_reviews_project_at on usage_reviews (project_id, at)
        `.execute(trx);
        await sql`
          create table usage_unit_attempts (
            event_id text primary key,
            project_id text not null,
            change_id text not null,
            unit_id text not null,
            round integer not null,
            outcome text not null,
            at integer not null
          )
        `.execute(trx);
        await sql`
          create index usage_unit_attempts_project_at on usage_unit_attempts (project_id, at)
        `.execute(trx);
        await sql`
          create index usage_unit_attempts_unit on usage_unit_attempts (unit_id)
        `.execute(trx);
        await sql`
          create table usage_decisions (
            event_id text primary key,
            project_id text not null,
            decision text not null,
            entry text not null,
            failed_entries text not null,
            at integer not null
          )
        `.execute(trx);
        await sql`
          create index usage_decisions_project_at on usage_decisions (project_id, at)
        `.execute(trx);
        await sql`
          create table usage_prices (
            model_id text primary key,
            input real not null,
            output real not null,
            cache_read real not null,
            cache_write real not null,
            updated_at integer not null
          )
        `.execute(trx);
        await sql`
          create table usage_aliases (
            from_model_id text primary key,
            to_model_id text not null,
            updated_at integer not null
          )
        `.execute(trx);
        await sql`
          create table usage_settings (
            id integer primary key check (id = 1),
            retention_days integer not null check (retention_days between 1 and 3650),
            version integer not null,
            updated_at integer not null
          )
        `.execute(trx);
      },
    },
  },
};
