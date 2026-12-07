import type { Kysely, Selectable } from "kysely";
import type { Connection } from "../domain/account.ts";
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

export function createConnectionRepository<DB extends ForgeTables>(
  db: Kysely<DB>,
): ConnectionRepository {
  // DB extends ForgeTables, but Kysely cannot resolve generic table lookups; narrow once here.
  const forge = db as unknown as Kysely<ForgeTables>;
  return {
    async add(c) {
      await forge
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
        .execute();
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
      return rows.map(toConnection);
    },
  };
}
