import type { Kysely } from "kysely";
import type { PackRepository } from "../server/ports.ts";
import { packToRow, rowToFlow, rowToPack, rowToVersion, versionToRow } from "./rows.ts";
import type { PacksTables } from "./schema.ts";

export function sqliteRepository(db: Kysely<PacksTables>): PackRepository {
  return {
    async findPack(id) {
      const row = await db
        .selectFrom("workflow_pack")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToPack(row);
    },

    async list() {
      const rows = await db.selectFrom("workflow_pack").selectAll().orderBy("id", "asc").execute();
      return rows.map(rowToPack);
    },

    async versions(packId) {
      const rows = await db
        .selectFrom("workflow_pack_version")
        .selectAll()
        .where("pack_id", "=", packId)
        .orderBy("number", "asc")
        .execute();
      return rows.map(rowToVersion);
    },

    async version(id) {
      const row = await db
        .selectFrom("workflow_pack_version")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToVersion(row);
    },

    async flows(ids) {
      if (ids.length === 0) return [];
      const rows = await db
        .selectFrom("workflow_pack_version")
        .select(["id", "number", "manifest"])
        .where("id", "in", ids)
        .execute();
      return rows.map(rowToFlow);
    },

    async insertPack(pack) {
      await db.insertInto("workflow_pack").values(packToRow(pack)).execute();
    },

    async insertVersion(version) {
      await db.insertInto("workflow_pack_version").values(versionToRow(version)).execute();
    },
  };
}
