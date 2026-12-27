import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const orchestratorMigrations: ModuleMigrations = {
  module: "orchestrator",
  migrations: {
    "202612260000_orchestrator_create_tables": {
      up: async (trx) => {
        await sql`
          create table orchestrator_chat_messages (
            project_id text not null,
            seq integer not null,
            id text not null,
            author text not null,
            text text not null,
            thread_kind text,
            thread_id text,
            reply_to text,
            idempotency_key text not null,
            submitted_attempt integer not null default 0,
            handed_back_attempt integer,
            handed_back_at integer,
            created_at integer not null,
            primary key (project_id, seq),
            unique (project_id, id),
            unique (project_id, idempotency_key)
          )
        `.execute(trx);
        await sql`
          create table orchestrator_chat_refs (
            project_id text not null,
            message_id text not null,
            position integer not null,
            role text not null,
            kind text not null,
            ref_id text not null,
            version integer not null,
            primary key (project_id, message_id, role, position),
            foreign key (project_id, message_id)
              references orchestrator_chat_messages (project_id, id)
          )
        `.execute(trx);
        await sql`
          create table orchestrator_conversations (
            project_id text primary key,
            conversation_id text not null,
            wakes integer not null default 0
          )
        `.execute(trx);
        await sql`
          create table orchestrator_own_requests (request_id text primary key)
        `.execute(trx);
      },
    },
    "202612260001_orchestrator_pending_scope_decisions": {
      up: async (trx) => {
        await sql`
          create table orchestrator_pending_scope_decisions (
            project_id text not null,
            idempotency_key text not null,
            change_id text not null,
            primary key (project_id, idempotency_key)
          )
        `.execute(trx);
      },
    },
    "202612260002_orchestrator_hand_back_reason": {
      up: async (trx) => {
        await sql`
          alter table orchestrator_chat_messages add column handed_back_reason text
        `.execute(trx);
      },
    },
    "202612260003_orchestrator_undelivered_events": {
      up: async (trx) => {
        await sql`
          create table orchestrator_undelivered_events (
            seq integer primary key autoincrement,
            project_id text not null,
            event_id text not null,
            route text not null,
            attempts integer not null default 0,
            unique (project_id, event_id)
          )
        `.execute(trx);
      },
    },
    "202701010000_orchestrator_routed_attempt": {
      up: async (trx) => {
        await sql`
          alter table orchestrator_chat_messages add column routed_attempt integer
        `.execute(trx);
        await sql`
          create index orchestrator_chat_unrouted
            on orchestrator_chat_messages (project_id, seq)
            where author = 'user' and routed_attempt is null
        `.execute(trx);
        await sql`
          create index orchestrator_chat_handed_back
            on orchestrator_chat_messages (project_id, seq)
            where author = 'user' and handed_back_attempt is not null
        `.execute(trx);
        await sql`
          create index orchestrator_chat_unsubmitted
            on orchestrator_chat_messages (project_id, seq)
            where author = 'user' and submitted_attempt = 0
        `.execute(trx);
      },
    },
    "202701020001_orchestrator_issue_labels": {
      up: async (trx) => {
        await sql`
          create table orchestrator_issue_labels (
            project_id text not null,
            issue integer not null,
            label text not null,
            primary key (project_id, issue, label)
          )
        `.execute(trx);
      },
    },
    "202701080000_orchestrator_clarifications": {
      up: async (trx) => {
        await sql`
          create table orchestrator_clarifications (
            project_id text not null,
            message_id text not null,
            attempt integer not null,
            question_id text not null,
            choices text not null,
            settled_target text,
            settled_by text,
            settled_done integer not null default 0,
            primary key (project_id, message_id, attempt),
            unique (project_id, question_id)
          )
        `.execute(trx);
        await sql`
          alter table orchestrator_chat_messages add column clarified_attempt integer
        `.execute(trx);
        await sql`
          create index orchestrator_clarifications_unsettled
            on orchestrator_clarifications (project_id)
            where settled_done = 0
        `.execute(trx);
      },
    },
    "202701080001_orchestrator_chat_thread": {
      up: async (trx) => {
        await sql`
          create index orchestrator_chat_thread
            on orchestrator_chat_messages (project_id, thread_kind, thread_id, seq)
            where thread_kind is not null
        `.execute(trx);
      },
    },
  },
};
