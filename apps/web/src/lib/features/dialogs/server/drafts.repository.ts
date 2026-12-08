import type { Clock } from "@livespec/contracts";
import type { openStore } from "@livespec/store";
import type { DialogDraftsTables } from "./drafts.store.ts";

/** Per-dialog draft input, keyed by `<kind>:<id>`; values are any JSON. */
export interface DialogDrafts {
  get(key: string): Promise<unknown | undefined>;
  save(key: string, value: unknown): Promise<void>;
  clear(key: string): Promise<void>;
}

/** `Kysely<DialogDraftsTables>`, named through `openStore` so the app needs no direct kysely import. */
type DraftsDb = ReturnType<typeof openStore<DialogDraftsTables>>;

export function createDialogDrafts(db: DraftsDb, clock: Clock): DialogDrafts {
  return {
    async get(key) {
      const row = await db
        .selectFrom("dialog_drafts")
        .select("value")
        .where("key", "=", key)
        .executeTakeFirst();
      return row === undefined ? undefined : (JSON.parse(row.value) as unknown);
    },
    async save(key, value) {
      const row = { key, value: JSON.stringify(value), updated_at: clock.now().getTime() };
      await db
        .insertInto("dialog_drafts")
        .values(row)
        .onConflict((c) =>
          c.column("key").doUpdateSet({ value: row.value, updated_at: row.updated_at }),
        )
        .execute();
    },
    async clear(key) {
      await db.deleteFrom("dialog_drafts").where("key", "=", key).execute();
    },
  };
}
