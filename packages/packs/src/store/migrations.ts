import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const packsMigrations: ModuleMigrations = {
  module: "packs",
  migrations: {
    "202612170000_packs_create_tables": {
      up: async (trx) => {
        await sql`
          create table workflow_pack (
            id text primary key,
            source text not null,
            name text not null
          )
        `.execute(trx);
        await sql`
          create table workflow_pack_version (
            id text primary key,
            pack_id text not null references workflow_pack (id),
            number integer not null,
            source_revision text not null,
            content_hash text not null,
            manifest text not null,
            skills text not null,
            installed_at integer not null,
            unique (pack_id, number)
          )
        `.execute(trx);
        await sql`
          create index workflow_pack_version_content on workflow_pack_version (pack_id, content_hash)
        `.execute(trx);
      },
    },
  },
};
