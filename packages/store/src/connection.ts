import { Database } from "bun:sqlite";
import { Kysely } from "kysely";
import { BunSqliteDialect } from "kysely-bun-sqlite-dialect";

/**
 * Opens (or creates) the SQLite file at `path` and returns a Kysely instance.
 * Close it with `db.destroy()`, which closes the underlying file handle.
 * `busyTimeoutMs` defaults to 5000 and must be an integer of at least 5000.
 */
export function openStore<DB>(path: string, options: { busyTimeoutMs?: number } = {}): Kysely<DB> {
  const busyTimeoutMs = options.busyTimeoutMs ?? 5000;
  if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 5000) {
    throw new RangeError(`busyTimeoutMs must be an integer >= 5000, got ${busyTimeoutMs}`);
  }
  const database = new Database(path, { create: true });
  try {
    database.run("pragma journal_mode = wal");
    database.run("pragma foreign_keys = on");
    database.run(`pragma busy_timeout = ${busyTimeoutMs}`);
  } catch (error) {
    database.close();
    throw error;
  }
  return new Kysely<DB>({
    dialect: new BunSqliteDialect({ database, transactionBehavior: "immediate" }),
  });
}
