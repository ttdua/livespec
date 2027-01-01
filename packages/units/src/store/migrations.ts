import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const unitsMigrations: ModuleMigrations = {
  module: "units",
  migrations: {
    "202612270000_units_create_tables": {
      up: async (trx) => {
        await sql`
          create table unit_plan (
            change_id text primary key,
            project_id text not null,
            change_name text not null,
            version integer not null,
            base_sha text,
            lock text
          )
        `.execute(trx);
        await sql`
          create table unit (
            id text primary key,
            change_id text not null,
            name text not null,
            position integer not null,
            contract text not null,
            classification text not null,
            digest text not null,
            locked_digest text,
            dropped integer not null,
            budget_from integer not null,
            stuck_request_id text
          )
        `.execute(trx);
        await sql`create unique index unit_name_unique on unit (change_id, name)`.execute(trx);
        await sql`create index unit_stuck on unit (stuck_request_id)`.execute(trx);
        await sql`
          create table unit_receipt (
            unit_id text not null,
            seq integer not null,
            change_id text not null,
            body text not null,
            at integer not null,
            primary key (unit_id, seq)
          )
        `.execute(trx);
        await sql`create index unit_receipt_change on unit_receipt (change_id)`.execute(trx);
        await sql`
          create table unit_amendment (
            id text primary key,
            change_id text not null,
            unit_name text not null,
            request_id text not null,
            body text not null,
            state text not null
          )
        `.execute(trx);
        await sql`
          create unique index unit_amendment_request on unit_amendment (request_id)
        `.execute(trx);
        await sql`create index unit_amendment_change on unit_amendment (change_id)`.execute(trx);
      },
    },
    "202701110000_units_versions_and_base_report": {
      up: async (trx) => {
        await sql`alter table unit add column version integer not null default 1`.execute(trx);
        await sql`
          alter table unit_plan add column revision integer not null default 1
        `.execute(trx);
        await sql`
          alter table unit_plan add column revised_at integer not null default 0
        `.execute(trx);
        await sql`update unit_plan set revision = version`.execute(trx);
        await sql`
          update unit set version = coalesce(
            (select version from unit_plan where unit_plan.change_id = unit.change_id),
            1
          )
        `.execute(trx);
        await sql`
          create table unit_base_report (
            change_id text primary key,
            seq integer not null,
            state text not null
          )
        `.execute(trx);
      },
    },
  },
};
