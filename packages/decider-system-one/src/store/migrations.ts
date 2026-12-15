import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const decidersMigrations: ModuleMigrations = {
  module: "deciders",
  migrations: {
    "202612250000_deciders_decision_triggers": {
      up: async (trx) => {
        await sql`
          create table decider_decision_triggers (
            decision_id text not null,
            session_id text,
            trigger_id text not null,
            kind text not null,
            position integer not null,
            primary key (decision_id, position)
          )
        `.execute(trx);
        await sql`
          create unique index decider_decision_triggers_session
          on decider_decision_triggers (session_id, trigger_id)
          where session_id is not null
        `.execute(trx);
        await sql`
          insert into decider_decision_triggers (decision_id, session_id, trigger_id, kind, position)
          select id, session_id, milestone_id, coalesce(milestone_kind, 'gate'), 0
          from decider_decisions
          where milestone_id is not null
        `.execute(trx);
        await sql`drop index decider_decisions_milestone`.execute(trx);
        await sql`alter table decider_decisions drop column milestone_id`.execute(trx);
        await sql`alter table decider_decisions drop column milestone_kind`.execute(trx);
      },
    },
    "202612240000_deciders_rubric_columns": {
      up: async (trx) => {
        await sql`alter table decider_decisions add column rubric_version integer`.execute(trx);
        await sql`alter table decider_decisions add column brief_chars integer`.execute(trx);
      },
    },
    "202612230001_deciders_tuning_tables": {
      up: async (trx) => {
        await sql`
          create table decider_tuning_targets (
            mode text not null,
            kind text not null,
            shares text not null,
            set_at text not null,
            primary key (mode, kind)
          )
        `.execute(trx);
        await sql`
          create table decider_tuning_policy (
            id integer primary key check (id = 1),
            policy text not null
          )
        `.execute(trx);
        await sql`
          create table decider_tuning_state (
            parameter text not null,
            mode text not null,
            state text not null,
            primary key (parameter, mode)
          )
        `.execute(trx);
        await sql`
          create table decider_tuning_history (
            id text primary key,
            parameter text not null,
            mode text not null,
            cause text not null,
            applied integer not null,
            from_value text not null,
            to_value text not null,
            at text not null,
            metrics text not null,
            reverts_id text,
            line text not null
          )
        `.execute(trx);
        await sql`
          create index decider_tuning_history_lookup
          on decider_tuning_history (parameter, mode, at)
        `.execute(trx);
      },
    },
    "202612230000_deciders_tuning_columns": {
      up: async (trx) => {
        await sql`alter table decider_decisions add column mode text`.execute(trx);
        await sql`alter table decider_decisions add column role text`.execute(trx);
        await sql`alter table decider_decisions add column milestone_kind text`.execute(trx);
        await sql`
          create index decider_decisions_tuning
          on decider_decisions (mode, occurred_at)
        `.execute(trx);
        await sql`
          create index decider_decisions_session
          on decider_decisions (session_id, occurred_at)
        `.execute(trx);
      },
    },
    "202612200000_deciders_tier_params": {
      up: async (trx) => {
        await sql`
          create table decider_tier_params (
            mode text primary key,
            basic_max real,
            broad_max real not null,
            frontier_min real
          )
        `.execute(trx);
        await sql`alter table decider_decisions add column tier text`.execute(trx);
        await sql`alter table decider_decisions add column answered_by text`.execute(trx);
      },
    },
    "202612180000_deciders_create_tables": {
      up: async (trx) => {
        await sql`
          create table decider_entries (
            id text primary key,
            url text not null,
            model text not null,
            key_env text not null,
            timeout_ms integer not null,
            enabled integer not null,
            position integer not null
          )
        `.execute(trx);
        await sql`
          create table decider_settings (
            key text primary key,
            value text not null
          )
        `.execute(trx);
        await sql`
          create table decider_effort_params (
            mode text primary key,
            low_max real not null,
            medium_max real not null,
            high_max real not null,
            lower_margin real not null
          )
        `.execute(trx);
        await sql`
          create table decider_decisions (
            id text primary key,
            project_id text not null,
            change_id text,
            session_id text,
            milestone_id text,
            kind text not null,
            request_id text not null,
            occurred_at text not null,
            entry text not null,
            failed_entries text not null,
            answer text,
            reason text not null,
            effort text
          )
        `.execute(trx);
        await sql`
          create unique index decider_decisions_milestone
          on decider_decisions (session_id, milestone_id)
          where milestone_id is not null
        `.execute(trx);
        await sql`
          create index decider_decisions_change
          on decider_decisions (change_id, occurred_at)
        `.execute(trx);
      },
    },
  },
};
