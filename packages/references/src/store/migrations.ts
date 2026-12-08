import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const referencesMigrations: ModuleMigrations = {
  module: "references",
  migrations: {
    "202612090000_references_create_tables": {
      up: async (trx) => {
        await sql`
          create table reference_items (
            id integer primary key autoincrement,
            project_id text not null,
            kind text not null,
            item_id text not null,
            version integer not null,
            title text not null,
            path text not null,
            text text not null,
            state text not null,
            open integer not null,
            updated_at integer not null,
            unique (project_id, kind, item_id)
          )
        `.execute(trx);
        await sql`
          create virtual table reference_items_fts using fts5(
            title, path, text, tokenize = 'trigram'
          )
        `.execute(trx);
      },
    },
  },
};
