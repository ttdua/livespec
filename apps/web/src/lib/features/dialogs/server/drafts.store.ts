import type { ModuleMigrations } from "@livespec/store";

/** Tables of the dialogs module; `key` is `<kind>:<id>`, `value` is JSON text. */
export type DialogDraftsTables = {
  dialog_drafts: { key: string; value: string; updated_at: number };
};

export const dialogsMigrations: ModuleMigrations = {
  module: "dialogs",
  migrations: {
    "202612080100_dialogs_create_drafts": {
      up: async (trx) => {
        await trx.schema
          .createTable("dialog_drafts")
          .addColumn("key", "text", (c) => c.primaryKey())
          .addColumn("value", "text", (c) => c.notNull())
          .addColumn("updated_at", "integer", (c) => c.notNull())
          .execute();
      },
    },
  },
};
