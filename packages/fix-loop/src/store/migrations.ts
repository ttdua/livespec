import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const fixLoopMigrations: ModuleMigrations = {
  module: "fixloop",
  migrations: {
    "202701040001_fixloop_create_tables": {
      up: async (trx) => {
        await sql`
          create table fixloop_build (
            unit_id text primary key,
            change_id text not null,
            project_id text not null,
            run integer not null,
            budget_from integer not null,
            digest text not null,
            dispatched_at integer not null,
            state_kind text not null,
            state text not null,
            release text,
            settled integer not null
          )
        `.execute(trx);
        await sql`create index fixloop_build_change on fixloop_build (change_id)`.execute(trx);
        await sql`create index fixloop_build_settled on fixloop_build (settled)`.execute(trx);
        await sql`
          create table fixloop_attempt (
            unit_id text not null,
            budget_from integer not null,
            round integer not null,
            session_id text not null,
            change_id text not null,
            task_id text not null,
            opened_at integer not null,
            report text,
            primary key (unit_id, budget_from, round, session_id)
          )
        `.execute(trx);
        await sql`create index fixloop_attempt_change on fixloop_attempt (change_id)`.execute(trx);
        await sql`create index fixloop_attempt_task on fixloop_attempt (task_id)`.execute(trx);
        await sql`
          create table fixloop_review (
            session_id text primary key,
            task_id text not null unique,
            change_id text not null,
            project_id text not null,
            phase_id text not null,
            iteration integer not null,
            opened_at integer not null,
            blocked text,
            work text not null,
            round_id text,
            state_kind text not null,
            state text not null
          )
        `.execute(trx);
        await sql`create index fixloop_review_change on fixloop_review (change_id)`.execute(trx);
        await sql`create index fixloop_review_state on fixloop_review (state_kind)`.execute(trx);
      },
    },
    "202701090001_fixloop_drop_review_round": {
      up: async (trx) => {
        await sql`alter table fixloop_review drop column round_id`.execute(trx);
      },
    },
  },
};
