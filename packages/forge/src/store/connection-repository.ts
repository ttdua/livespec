import type { Kysely, Selectable } from "kysely";
import type { Connection } from "../domain/account.ts";
import { decodeReport, encodeReport, type ListedConnection } from "../domain/scope-report.ts";
import type { ConnectionRepository } from "../ports.ts";
import type { ForgeConnectionsTable, ForgeTables } from "./schema.ts";

function toConnection(row: Selectable<ForgeConnectionsTable>): Connection {
  return {
    ref: row.ref,
    forge: row.forge,
    host: row.host,
    user: row.user,
    ...(row.tea_login === null ? {} : { teaLogin: row.tea_login }),
    ...(row.base_url === null ? {} : { baseUrl: row.base_url }),
    connectedAt: new Date(row.created_at),
  };
}

/** Corrupt or unrecognised stored JSON lists as no scope. */
function toListed(row: Selectable<ForgeConnectionsTable>): ListedConnection {
  const report = row.scope_report === null ? undefined : decodeReport(row.scope_report);
  if (report === undefined || row.scope_checked_at === null) return toConnection(row);
  return { ...toConnection(row), scope: { report, checkedAt: new Date(row.scope_checked_at) } };
}

export function createConnectionRepository<DB extends ForgeTables>(
  db: Kysely<DB>,
): ConnectionRepository {
  // DB extends ForgeTables, but Kysely cannot resolve generic table lookups; narrow once here.
  const forge = db as unknown as Kysely<ForgeTables>;
  return {
    async add(c) {
      const result = await forge
        .insertInto("forge_connections")
        .values({
          ref: c.ref,
          forge: c.forge,
          host: c.host,
          user: c.user,
          tea_login: c.teaLogin ?? null,
          base_url: c.baseUrl ?? null,
          created_at: c.connectedAt.getTime(),
        })
        .onConflict((oc) => oc.column("ref").doNothing())
        .executeTakeFirst();
      return (result.numInsertedOrUpdatedRows ?? 0n) > 0n;
    },
    async saveReport(ref, report, checkedAt) {
      const result = await forge
        .updateTable("forge_connections")
        .set({ scope_report: encodeReport(report), scope_checked_at: checkedAt.getTime() })
        .where("ref", "=", ref)
        .executeTakeFirst();
      return result.numUpdatedRows > 0n;
    },
    async get(ref) {
      const row = await forge
        .selectFrom("forge_connections")
        .selectAll()
        .where("ref", "=", ref)
        .executeTakeFirst();
      return row === undefined ? undefined : toConnection(row);
    },
    async list() {
      const rows = await forge
        .selectFrom("forge_connections")
        .selectAll()
        .orderBy("created_at")
        .orderBy("ref")
        .execute();
      return rows.map(toListed);
    },
  };
}
