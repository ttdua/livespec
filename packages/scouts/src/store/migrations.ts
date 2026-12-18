import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const scoutsMigrations: ModuleMigrations = {
  module: "scouts",
  migrations: {
    "202612300000_scouts_create_tables": {
      up: async (trx) => {
        await sql`
          create table scout_survey (
            id text primary key,
            task_id text not null unique,
            project_id text not null,
            subject_kind text not null,
            subject_id text not null,
            dispatcher text not null,
            task text not null,
            state text not null,
            result text,
            version integer not null,
            opened_at integer not null,
            closed_at integer
          )
        `.execute(trx);
        await sql`
          create index scout_survey_subject on scout_survey (subject_kind, subject_id)
        `.execute(trx);
        await sql`
          create table scout_finding (
            survey_id text not null,
            seq integer not null,
            text text not null,
            files text not null,
            evidence text not null,
            recorded_at integer not null,
            primary key (survey_id, seq)
          )
        `.execute(trx);
      },
    },
  },
};
