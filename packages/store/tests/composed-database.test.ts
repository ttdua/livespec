import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Generated, type Kysely } from "kysely";
import { openStore } from "../src/connection";
import { migrateToLatest } from "../src/migrations";
import { storeMigrations, type OutboxTables } from "../src/outbox/schema";
import { transact, type UnitOfWork } from "../src/transaction";

interface ItemTables {
  items: { id: Generated<number>; name: string };
}

type Database = OutboxTables & ItemTables;

async function countItems(db: Kysely<ItemTables>): Promise<number> {
  const row = await db
    .selectFrom("items")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return row.n;
}

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "store-composed-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("composed database is accepted by module-typed functions", async () => {
  const db: Kysely<Database> = openStore<Database>(join(dir, "store.sqlite"));
  try {
    await migrateToLatest(db, [
      {
        module: "items",
        migrations: {
          "202601010000_items_create_items": {
            up: async (trx) => {
              await sql`create table items (id integer primary key autoincrement, name text not null)`.execute(
                trx,
              );
            },
          },
        },
      },
    ]);
    expect(await countItems(db)).toBe(0);
  } finally {
    await db.destroy();
  }
});

test("transact accepts the composed database", async () => {
  const db: Kysely<Database> = openStore<Database>(join(dir, "store.sqlite"));
  try {
    await migrateToLatest(db, [
      storeMigrations,
      {
        module: "items",
        migrations: {
          "202601010000_items_create_items": {
            up: async (trx) => {
              await sql`create table items (id integer primary key autoincrement, name text not null)`.execute(
                trx,
              );
            },
          },
        },
      },
    ]);
    await transact(db, { now: () => new Date() }, async (uow: UnitOfWork<Database, never>) => {
      await uow.trx.insertInto("items").values({ name: "a" }).execute();
    });
    expect(await countItems(db)).toBe(1);
  } finally {
    await db.destroy();
  }
});
