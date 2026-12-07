import { Database } from "bun:sqlite";
import { Kysely } from "kysely";
import { BunSqliteDialect } from "kysely-bun-sqlite-dialect";

/**
 * Opens (or creates) the SQLite file at `path` and returns a Kysely instance.
 * Close it with `db.destroy()`, which closes the underlying file handle.
 */
export function openStore<DB>(path: string): Kysely<DB> {
  const database = new Database(path, { create: true });
  try {
    database.run("pragma journal_mode = wal");
    database.run("pragma foreign_keys = on");
    database.run("pragma busy_timeout = 5000");
  } catch (error) {
    database.close();
    throw error;
  }
  return new Kysely<DB>({
    dialect: new BunSqliteDialect({ database, transactionBehavior: "immediate" }),
  });
}
