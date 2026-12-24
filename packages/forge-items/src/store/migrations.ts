import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const forgeItemsMigrations: ModuleMigrations = {
  module: "forgeitems",
  migrations: {
    "202701060000_forgeitems_create_tables": {
      up: async (trx) => {
        await sql`
          create table forge_items (
            project_id text not null,
            number integer not null,
            kind text not null,
            title text not null,
            body text not null,
            state text not null,
            version integer not null,
            read_at integer not null,
            primary key (project_id, number)
          )
        `.execute(trx);
        await sql`
          create table forge_item_misses (
            project_id text not null,
            number integer not null,
            checked_at integer not null,
            primary key (project_id, number)
          )
        `.execute(trx);
      },
    },
  },
};
