import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const shapingsMigrations: ModuleMigrations = {
  module: "shapings",
  migrations: {
    "202612210000_shapings_create_tables": {
      up: async (trx) => {
        await sql`
          create table shaping (
            id text primary key,
            project_id text not null,
            title text not null,
            stage text not null,
            round integer not null,
            review_request_id text,
            pack_id text not null,
            workflow_pack_version_id text not null,
            pack_number integer not null,
            brief text,
            outcome text,
            decline_reason text,
            opened_at integer not null,
            activated_at integer,
            closed_at integer,
            updated_at integer not null,
            version integer not null,
            idempotency_key text
          )
        `.execute(trx);
        await sql`
          create unique index shaping_key_unique on shaping (project_id, idempotency_key)
        `.execute(trx);
        await sql`create index shaping_stage on shaping (stage, opened_at, id)`.execute(trx);
        await sql`
          create table shaping_source (
            shaping_id text not null references shaping (id),
            seq integer not null,
            kind text not null,
            ref text not null,
            version text not null,
            title text,
            added_at integer not null,
            primary key (shaping_id, seq)
          )
        `.execute(trx);
        await sql`
          create table shaping_related_issue (
            shaping_id text not null references shaping (id),
            number integer not null,
            title text not null,
            state text not null,
            reason text not null,
            primary key (shaping_id, number)
          )
        `.execute(trx);
        await sql`
          create table shaping_finding (
            shaping_id text not null references shaping (id),
            seq integer not null,
            claim text not null,
            status text not null,
            evidence text not null,
            round integer not null,
            recorded_at integer not null,
            primary key (shaping_id, seq)
          )
        `.execute(trx);
        await sql`
          create table shaping_step (
            shaping_id text not null references shaping (id),
            seq integer not null,
            kind text not null,
            at integer not null,
            actor text not null,
            round integer not null,
            detail text,
            primary key (shaping_id, seq)
          )
        `.execute(trx);
        await sql`
          create table shaping_board (
            project_id text primary key,
            version integer not null
          )
        `.execute(trx);
      },
    },
    "202612280000_shapings_source_content": {
      up: async (trx) => {
        await sql`alter table shaping_source add column content text`.execute(trx);
        await sql`alter table shaping_source add column tags text`.execute(trx);
      },
    },
    "202612310000_shapings_change_issues": {
      up: async (trx) => {
        await sql`
          create table shaping_change_issue (
            project_id text not null,
            change_id text not null,
            issue integer not null,
            primary key (project_id, change_id, issue)
          )
        `.execute(trx);
        // Existing approvals: created entries (brief entry at the outcome index) and amendments
        // listed as amended. Entries with no created change are skipped by the join.
        await sql`
          insert or ignore into shaping_change_issue (project_id, change_id, issue)
          select s.project_id, json_extract(c.value, '$.id'), i.value
          from shaping s,
            json_each(s.outcome, '$.created') c,
            json_each(json_extract(s.brief, '$.changes[' || json_extract(c.value, '$.index') || '].covers')) i
          where s.stage = 'approved' and s.brief is not null and s.outcome is not null
          union
          select s.project_id, json_extract(a.value, '$.changeId'), i.value
          from shaping s,
            json_each(s.brief, '$.amendments') a,
            json_each(json_extract(a.value, '$.covers')) i
          where s.stage = 'approved' and s.brief is not null and s.outcome is not null
            and json_extract(a.value, '$.changeId') in (
              select json_extract(m.value, '$.id') from json_each(s.outcome, '$.amended') m
            )
        `.execute(trx);
      },
    },
  },
};
