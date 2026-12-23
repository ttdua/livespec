import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

/** Tables the in-unit fakes write through the unit, so they roll back with it. */
export interface ShapingFakeTables {
  shapingfake_change: {
    id: string;
    project_id: string;
    name: string;
    stage: string;
    priority: string;
    depends_on: string;
    shaping_id: string | null;
    context: string | null;
    idempotency_key: string | null;
    seq: number;
  };
  shapingfake_note: { change_id: string; seq: number; note: string };
  shapingfake_review: {
    idempotency_key: string;
    request_id: string;
    project_id: string;
    shaping_id: string;
    round: number;
    version: number;
    content: string;
    state: string;
    reason: string | null;
  };
}

export const shapingFakesMigrations: ModuleMigrations = {
  module: "shapingfakes",
  migrations: {
    "202612210001_shapingfakes_create_tables": {
      up: async (trx) => {
        await sql`
          create table shapingfake_change (
            id text primary key,
            project_id text not null,
            name text not null,
            stage text not null,
            priority text not null,
            depends_on text not null,
            shaping_id text,
            context text,
            idempotency_key text,
            seq integer not null
          )
        `.execute(trx);
        await sql`
          create table shapingfake_note (
            change_id text not null,
            seq integer not null,
            note text not null,
            primary key (change_id, seq)
          )
        `.execute(trx);
        await sql`
          create table shapingfake_review (
            idempotency_key text primary key,
            request_id text not null,
            project_id text not null,
            shaping_id text not null,
            round integer not null,
            version integer not null,
            content text not null,
            state text not null,
            reason text
          )
        `.execute(trx);
      },
    },
  },
};
