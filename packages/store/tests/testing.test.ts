import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sql, type Generated, type Kysely } from "kysely";
import type { ModuleMigrations } from "../src/migrations";
import type { OutboxTables } from "../src/outbox/schema";
import { createTestStoreIn } from "../src/test-store";
import { createTestStore } from "./testing";

interface ItemTables {
  items: { id: Generated<number>; name: string };
}
type Database = OutboxTables & ItemTables;

const itemsModule: ModuleMigrations = {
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
};

async function itemCount(store: { db: Kysely<Database> }): Promise<number> {
  const row = await store.db
    .selectFrom("items")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return row.n;
}

test("creates isolated migrated databases", async () => {
  const first = await createTestStore<Database>({ modules: [itemsModule] });
  const second = await createTestStore<Database>({ modules: [itemsModule] });
  try {
    await first.db.insertInto("items").values({ name: "a" }).execute();
    expect(await itemCount(first)).toBe(1);
    expect(await itemCount(second)).toBe(0);
    expect(await first.db.selectFrom("store_effects").selectAll().execute()).toEqual([]);
    expect(await second.db.selectFrom("store_effects").selectAll().execute()).toEqual([]);
    expect(first.path).not.toBe(second.path);
  } finally {
    await first.dispose();
    await second.dispose();
  }
});

test("dispose removes the temporary directory", async () => {
  const store = await createTestStore();
  await store.dispose();
  expect(existsSync(dirname(store.path))).toBe(false);
  await expect(store.db.selectFrom("store_effects").selectAll().execute()).rejects.toThrow();
  await store.dispose();
});

test("await using disposes the store", async () => {
  let path = "";
  {
    await using store = await createTestStore();
    path = store.path;
    expect(existsSync(dirname(path))).toBe(true);
  }
  expect(existsSync(dirname(path))).toBe(false);
});

test("disposes the directory when a migration fails", async () => {
  const base = await mkdtemp(join(tmpdir(), "livespec-store-test-"));
  try {
    const bad: ModuleMigrations = {
      module: "bad",
      migrations: {
        "202601010000_bad_boom": {
          up: async () => {
            throw new Error("boom");
          },
        },
      },
    };
    await expect(createTestStoreIn(base, [bad])).rejects.toThrow("boom");
    expect(readdirSync(base)).toEqual([]);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
