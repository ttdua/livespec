import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const sessionsMigrations: ModuleMigrations = {
  module: "sessions",
  migrations: {
    "202612200000_sessions_create_tables": {
      up: async (trx) => {
        await sql`
          create table sessions (
            id text primary key,
            project_id text not null,
            subject_kind text not null,
            subject_id text not null,
            role text not null,
            generation integer,
            task_id text not null,
            cwd text not null,
            work text not null,
            phase_kind text,
            pack text,
            decision_id text,
            priority text not null default 'normal',
            paused integer not null default 0,
            agent_id text,
            model_id text,
            effort text,
            agent_session_id text,
            state text not null,
            warm_until text,
            activity_version integer not null default 0,
            created_at text not null,
            ended_at text,
            end_reason text,
            unique (subject_kind, subject_id, role, generation)
          )
        `.execute(trx);
        await sql`
          create index sessions_subject on sessions (subject_kind, subject_id, created_at)
        `.execute(trx);
        await sql`create index sessions_state on sessions (state)`.execute(trx);
        await sql`
          create table session_milestones (
            input_id text primary key,
            session_id text not null,
            kind text not null,
            milestone_id text not null,
            outcome text,
            decision_id text,
            decided_at text
          )
        `.execute(trx);
        await sql`
          create index session_milestones_session on session_milestones (session_id)
        `.execute(trx);
        await sql`
          create table session_activity (
            session_id text not null,
            seq integer not null,
            kind text not null,
            text text not null,
            at text not null,
            primary key (session_id, seq)
          )
        `.execute(trx);
      },
    },
    "202612240000_sessions_brief": {
      up: async (trx) => {
        await sql`alter table sessions add column brief text`.execute(trx);
      },
    },
    "202612250000_sessions_effort_triggers": {
      up: async (trx) => {
        await sql`alter table session_milestones rename to session_effort_triggers`.execute(trx);
        await sql`
          alter table session_effort_triggers rename column milestone_id to trigger_id
        `.execute(trx);
        await sql`drop index session_milestones_session`.execute(trx);
        await sql`
          create index session_effort_triggers_session on session_effort_triggers (session_id)
        `.execute(trx);
      },
    },
    "202701030000_sessions_turns": {
      up: async (trx) => {
        await sql`
          create table session_turns (
            session_id text not null,
            seq integer not null,
            state text not null,
            tool_calls integer not null,
            failed_tool_calls integer not null,
            at text not null,
            primary key (session_id, seq)
          )
        `.execute(trx);
      },
    },
    "202701040000_sessions_dispatch_facts": {
      up: async (trx) => {
        await sql`alter table sessions add column unit_id text`.execute(trx);
        await sql`alter table sessions add column attempt integer`.execute(trx);
        await sql`alter table sessions add column tried_models text`.execute(trx);
        await sql`alter table sessions add column pin text`.execute(trx);
      },
    },
    "202701040002_sessions_detail_and_hold": {
      up: async (trx) => {
        await sql`alter table session_activity add column summary text`.execute(trx);
        await sql`alter table session_activity add column detail text`.execute(trx);
        await sql`alter table sessions add column hold_after integer`.execute(trx);
      },
    },
    "202701090000_sessions_role_key": {
      up: async (trx) => {
        await sql`alter table sessions add column role_key text not null default ''`.execute(trx);
        await sql`
          update sessions
          set role_key = case when role in ('main', 'shaping') then role else task_id end
        `.execute(trx);
      },
    },
  },
};
