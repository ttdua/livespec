import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Generated, type Kysely } from "kysely";
import type { Clock } from "./clock";
import { openStore } from "./connection";
import { migrateToLatest, type ModuleMigrations } from "./migrations";
import { storeMigrations, type OutboxTables } from "./outbox/schema";
import { transact, type UnitOfWork } from "./transaction";

interface ItemTables {
  items: { id: Generated<number>; name: string };
}
type Database = OutboxTables & ItemTables;
interface TestEvent {
  type: string;
}

const clock: Clock = { now: () => new Date(1_000_000) };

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

let dir: string;
let db: Kysely<Database>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "store-transact-"));
  db = openStore<Database>(join(dir, "store.sqlite"));
  await migrateToLatest(db, [storeMigrations, itemsModule]);
});

afterEach(async () => {
  await db.destroy();
  await rm(dir, { recursive: true, force: true });
});

async function itemCount(): Promise<number> {
  const row = await db
    .selectFrom("items")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return row.n;
}

async function effectKeys(): Promise<string[]> {
  const rows = await db.selectFrom("store_effects").select("idempotency_key").execute();
  return rows.map((row) => row.idempotency_key);
}

const effect = (idempotencyKey: string) => ({ kind: "notify", idempotencyKey, payload: {} });

test("commits and returns value and events in order", async () => {
  const result = await transact(db, clock, async (uow: UnitOfWork<Database, TestEvent>) => {
    await uow.trx.insertInto("items").values({ name: "a" }).execute();
    uow.recordEvent({ type: "a" });
    uow.recordEvent({ type: "b" });
    return 42;
  });
  expect(result.value).toBe(42);
  expect(result.events).toEqual([{ type: "a" }, { type: "b" }]);
  expect(await itemCount()).toBe(1);
});

test("lists only newly added effects", async () => {
  await transact(db, clock, (uow: UnitOfWork<Database, never>) => uow.enqueueEffect(effect("k1")));
  const result = await transact(db, clock, async (uow: UnitOfWork<Database, never>) => {
    await uow.enqueueEffect(effect("k2"));
    await uow.enqueueEffect(effect("k1"));
  });
  expect(result.enqueuedEffects.map((e) => e.idempotencyKey)).toEqual(["k2"]);
});

test("same key twice in one unit lists one effect", async () => {
  const result = await transact(db, clock, async (uow: UnitOfWork<Database, never>) => {
    await uow.enqueueEffect(effect("k3"));
    return uow.enqueueEffect(effect("k3"));
  });
  expect(result.value).toEqual({ added: false });
  expect(result.enqueuedEffects).toHaveLength(1);
  expect((await effectKeys()).filter((key) => key === "k3")).toHaveLength(1);
});

test("rolls back writes, events and effects when the unit throws", async () => {
  const boom = new Error("boom");
  const run = transact(db, clock, async (uow: UnitOfWork<Database, TestEvent>) => {
    await uow.trx.insertInto("items").values({ name: "a" }).execute();
    uow.recordEvent({ type: "a" });
    await uow.enqueueEffect(effect("k4"));
    throw boom;
  });
  expect(await run.catch((error: unknown) => error)).toBe(boom);
  expect(await itemCount()).toBe(0);
  expect(await effectKeys()).not.toContain("k4");
});
