import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const reviewsMigrations: ModuleMigrations = {
  module: "reviews",
  migrations: {
    "202612280000_reviews_create_tables": {
      up: async (trx) => {
        await sql`
          create table review_round (
            id text primary key,
            project_id text not null,
            change_id text not null,
            phase_id text not null,
            phase_kind text not null,
            iteration integer not null,
            subject_unit_id text,
            persona text,
            number integer not null,
            reviewer_session text not null,
            advisory integer not null,
            head_sha text not null,
            state text not null,
            summary text,
            opened_at integer not null,
            completed_at integer
          )
        `.execute(trx);
        await sql`
          create index review_round_change on review_round (change_id, phase_id)
        `.execute(trx);
        await sql`
          create table review_finding (
            id text primary key,
            round_id text not null,
            change_id text not null,
            project_id text not null,
            severity text not null,
            category text not null,
            title text not null,
            location text not null,
            evidence text not null,
            fix text not null,
            route text not null,
            item_version integer not null,
            verdicts text not null,
            rebuttals text not null,
            decisions text not null,
            choice text,
            disposition text,
            disposition_kind text,
            target_id text
          )
        `.execute(trx);
        await sql`create index review_finding_round on review_finding (round_id)`.execute(trx);
        await sql`create index review_finding_change on review_finding (change_id)`.execute(trx);
        await sql`
          create index review_finding_project_kind on review_finding (project_id, disposition_kind)
        `.execute(trx);
        await sql`create index review_finding_target on review_finding (target_id)`.execute(trx);
        await sql`
          create table review_budget (
            subject_key text primary key,
            budget_from integer not null,
            attempt integer not null,
            stuck_request_id text
          )
        `.execute(trx);
        await sql`
          create table review_version (
            change_id text primary key,
            version integer not null
          )
        `.execute(trx);
      },
    },
  },
};
