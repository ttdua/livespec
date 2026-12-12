import { domainError, err, ok } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { AppSettingsRepository } from "../server/ports.ts";
import { appHistoryToRow, parseAppSettings, rowToAppHistory } from "./rows.ts";
import type { ProjectsTables } from "./schema.ts";

export function sqliteAppSettingsRepository(
  db: Kysely<OutboxTables & ProjectsTables>,
): AppSettingsRepository {
  return {
    async get() {
      const row = await db
        .selectFrom("app_settings")
        .selectAll()
        .where("id", "=", 1)
        .executeTakeFirst();
      return row === undefined
        ? undefined
        : { version: row.version, value: parseAppSettings(row.settings) };
    },

    async insertInitial(value, history) {
      const inserted = await db
        .insertInto("app_settings")
        .values({ id: 1, version: value.version, settings: JSON.stringify(value.value) })
        .onConflict((oc) => oc.doNothing())
        .executeTakeFirst();
      if (!inserted.numInsertedOrUpdatedRows) return false; // undefined or 0n
      await db.insertInto("app_settings_versions").values(appHistoryToRow(history)).execute();
      return true;
    },

    async save(expectedVersion, next, history) {
      const updated = await db
        .updateTable("app_settings")
        .set({ version: next.version, settings: JSON.stringify(next.value) })
        .where("id", "=", 1)
        .where("version", "=", expectedVersion)
        .executeTakeFirst();
      if (updated.numUpdatedRows === 0n) {
        return err(domainError("settings-conflict", "app settings changed concurrently"));
      }
      await db.insertInto("app_settings_versions").values(appHistoryToRow(history)).execute();
      return ok(undefined);
    },

    async history() {
      const rows = await db
        .selectFrom("app_settings_versions")
        .selectAll()
        .orderBy("version", "desc")
        .execute();
      return rows.map(rowToAppHistory);
    },
  };
}
