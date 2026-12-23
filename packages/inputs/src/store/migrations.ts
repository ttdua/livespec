import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const inputsMigrations: ModuleMigrations = {
  module: "inputs",
  migrations: {
    "202612080100_inputs_create_tables": {
      up: async (trx) => {
        await sql`
          create table inputs (
            position integer primary key autoincrement,
            id text not null unique,
            project_id text not null,
            session_id text not null,
            class text not null,
            text text not null,
            idempotency_key text not null unique,
            state text not null,
            enqueued_at integer not null
          )
        `.execute(trx);
        await sql`
          create index inputs_session_state_position on inputs (session_id, state, position)
        `.execute(trx);
        await sql`
          create table input_transitions (
            input_id text not null references inputs (id),
            seq integer not null,
            kind text not null,
            session_id text not null,
            delivery text,
            at integer not null,
            primary key (input_id, seq)
          )
        `.execute(trx);
        await sql`
          create table routing_records (
            project_id text not null,
            message_id text not null,
            decision text not null,
            change_id text,
            input_id text,
            reason text not null,
            evidence text not null,
            at integer not null,
            primary key (project_id, message_id)
          )
        `.execute(trx);
        await sql`
          create table routing_redirects (
            project_id text not null,
            message_id text not null,
            seq integer not null,
            decision text not null,
            change_id text,
            input_id text,
            at integer not null,
            primary key (project_id, message_id, seq),
            foreign key (project_id, message_id) references routing_records (project_id, message_id)
          )
        `.execute(trx);
      },
    },
    "202612260000_inputs_ack_line": {
      up: async (trx) => {
        await sql`alter table inputs add column ack_line text`.execute(trx);
      },
    },
    "202701020000_inputs_routing_issues": {
      up: async (trx) => {
        await sql`alter table routing_records add column issues text`.execute(trx);
        await sql`alter table routing_redirects add column issues text`.execute(trx);
        await sql`
          create table routing_issue_links (
            project_id text not null,
            message_id text not null,
            change_id text not null,
            issue integer not null,
            kept integer not null default 0,
            primary key (project_id, message_id, change_id, issue)
          )
        `.execute(trx);
        await sql`
          create index routing_issue_links_change
          on routing_issue_links (project_id, change_id, issue)
        `.execute(trx);
      },
    },
  },
};
