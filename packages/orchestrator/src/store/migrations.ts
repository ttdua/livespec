import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const orchestratorMigrations: ModuleMigrations = {
  module: "orchestrator",
  migrations: {
    "202612150100_orchestrator_create_tables": {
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
    "202612150200_orchestrator_pending_scope_decisions": {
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
  },
};
