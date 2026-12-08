import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const verifyMigrations: ModuleMigrations = {
  module: "verify",
  migrations: {
    "202612110100_verify_create_runs": {
      up: async (trx) => {
        await sql`
          create table verify_runs (
            id text primary key,
            project_id text not null,
            change_id text not null,
            unit_id text,
            session_id text,
            target_kind text not null,
            target text not null,
            base_sha text,
            command text not null,
            timeout_ms integer not null,
            state text not null check (state in ('running', 'finished')),
            outcome text,
            exit_code integer,
            signal text,
            reason text,
            duration_ms integer,
            output_tail text,
            started_at integer not null,
            finished_at integer
          )
        `.execute(trx);
        await sql`
          create index verify_runs_change_started on verify_runs (change_id, started_at)
        `.execute(trx);
        await sql`
          create index verify_runs_memo on verify_runs (project_id, base_sha, command)
        `.execute(trx);
      },
    },
  },
};
