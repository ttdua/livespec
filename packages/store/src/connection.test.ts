import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { openStore } from "./connection";

interface Schema {
  parent: { id: number };
  child: { parent_id: number };
  t: { id: number };
}

let dir: string;
let path: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "store-connection-"));
  path = join(dir, "store.sqlite");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("openStore", () => {
  test("creates the file with WAL, foreign keys and busy timeout", async () => {
    expect(existsSync(path)).toBe(false);
    const db = openStore<Schema>(path);
    try {
      await sql`select 1`.execute(db);
      expect(existsSync(path)).toBe(true);
      const journal = await sql<{ journal_mode: string }>`pragma journal_mode`.execute(db);
      expect(journal.rows[0]?.journal_mode).toBe("wal");
      const fk = await sql<{ foreign_keys: number }>`pragma foreign_keys`.execute(db);
      expect(fk.rows[0]?.foreign_keys).toBe(1);
      const busy = await sql<{ timeout: number }>`pragma busy_timeout`.execute(db);
      expect(busy.rows[0]?.timeout).toBeGreaterThanOrEqual(5000);
    } finally {
      await db.destroy();
    }
  });

  test("busy timeout from options", async () => {
    const db = openStore<Schema>(path, { busyTimeoutMs: 7000 });
    try {
      const busy = await sql<{ timeout: number }>`pragma busy_timeout`.execute(db);
      expect(busy.rows[0]?.timeout).toBe(7000);
    } finally {
      await db.destroy();
    }
  });

  test("busy timeout defaults to 5000", async () => {
    const db = openStore<Schema>(path);
    try {
      const busy = await sql<{ timeout: number }>`pragma busy_timeout`.execute(db);
      expect(busy.rows[0]?.timeout).toBe(5000);
    } finally {
      await db.destroy();
    }
  });

  test("busy timeout below 5000 is rejected", () => {
    expect(() => openStore<Schema>(path, { busyTimeoutMs: 4999 })).toThrow(RangeError);
    expect(existsSync(path)).toBe(false);
  });

  test("enforces foreign keys", async () => {
    const db = openStore<Schema>(path);
    try {
      await sql`create table parent (id integer primary key)`.execute(db);
      await sql`create table child (parent_id integer references parent (id))`.execute(db);
      const insert = sql`insert into child (parent_id) values (1)`.execute(db);
      await expect(insert).rejects.toThrow("FOREIGN KEY");
    } finally {
      await db.destroy();
    }
  });

  test("transaction holds the write lock from its start", async () => {
    const db = openStore<Schema>(path);
    const other = new Database(path);
    try {
      await sql`create table t (id integer primary key)`.execute(db);
      other.run("pragma busy_timeout = 0");
      await db.transaction().execute(async () => {
        // No statement has run yet inside the transaction.
        expect(() => other.run("insert into t (id) values (1)")).toThrow(/locked|busy/);
      });
      other.run("insert into t (id) values (1)");
      const rows = other.query<{ n: number }, []>("select count(*) as n from t").get();
      expect(rows?.n).toBe(1);
    } finally {
      other.close();
      await db.destroy();
    }
  });

  test("closed store fails queries and releases the file", async () => {
    // openStore hides the bun:sqlite handle, so spy on its close() to observe
    // that destroy() reaches the real file handle.
    const original = Database.prototype.close;
    let closed = 0;
    Database.prototype.close = function (this: Database, ...args: []) {
      closed++;
      return original.apply(this, args);
    };
    try {
      const db = openStore<Schema>(path);
      try {
        await sql`create table t (id integer primary key)`.execute(db);
        expect(closed).toBe(0);
      } finally {
        await db.destroy();
      }
      expect(closed).toBe(1);
      await expect(db.selectFrom("t").selectAll().execute()).rejects.toThrow();
    } finally {
      Database.prototype.close = original;
    }
    await rm(dir, { recursive: true });
    expect(existsSync(dir)).toBe(false);
  });
});
