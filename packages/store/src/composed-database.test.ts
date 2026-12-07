import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Generated, type Kysely } from "kysely";
import { openStore } from "./connection";
import { migrateToLatest } from "./migrations";

// Stand-in until OutboxTables lands.
interface StoreTables {
  store_effects: { id: Generated<number> };
}

interface ItemTables {
  items: { id: Generated<number>; name: string };
}

type Database = StoreTables & ItemTables;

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
