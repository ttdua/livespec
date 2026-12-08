import { afterEach, beforeEach, expect, test } from "bun:test";
import { sql, type Generated, type Kysely } from "kysely";
import type { Clock } from "./clock";
import type { ModuleMigrations } from "./migrations";
import type { OutboxTables } from "./outbox/schema";
import { createTestStore, type TestStore } from "./testing";
import { attachProjectors, type Projector } from "./projectors";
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

let store: TestStore<Database>;
let db: Kysely<Database>;

beforeEach(async () => {
  store = await createTestStore<Database>({ modules: [itemsModule] });
  db = store.db;
});

afterEach(async () => {
  await store.dispose();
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

async function createProjRows(target: Kysely<Database>): Promise<void> {
  await sql`create table proj_rows (event text not null)`.execute(target);
}

async function projRows(target: Kysely<Database>): Promise<string[]> {
  const { rows } = await sql<{ event: string }>`select event from proj_rows`.execute(target);
  return rows.map((row) => row.event);
}

function insertingProjector(
  name: string,
  calls: { name: string; trx: unknown; events: readonly string[] }[],
): Projector<Database, string> {
  return {
    name,
    project: async (trx, events) => {
      calls.push({ name, trx, events });
      for (const event of events)
        await sql`insert into proj_rows (event) values (${event})`.execute(trx);
    },
  };
}

test("projectors run before commit with the unit's trx and events", async () => {
  await createProjRows(db);
  const calls: { name: string; trx: unknown; events: readonly string[] }[] = [];
  attachProjectors(db, [insertingProjector("p", calls)]);
  const result = await transact(db, clock, async (uow: UnitOfWork<Database, string>) => {
    uow.recordEvent("e1");
    uow.recordEvent("e2");
    return uow.trx;
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.events).toEqual(["e1", "e2"]);
  expect(calls[0]?.trx).toBe(result.value);
  expect(await projRows(db)).toEqual(["e1", "e2"]);
});

test("a failing projector rolls the unit back", async () => {
  await createProjRows(db);
  const boom = new Error("boom");
  attachProjectors<Database, string>(db, [
    {
      name: "bad",
      project: async () => {
        throw boom;
      },
    },
  ]);
  const run = transact(db, clock, async (uow: UnitOfWork<Database, string>) => {
    await uow.trx.insertInto("items").values({ name: "a" }).execute();
    uow.recordEvent("e1");
  });
  expect(await run.catch((error: unknown) => error)).toBe(boom);
  expect(await itemCount()).toBe(0);
  expect(await projRows(db)).toEqual([]);
});

test("no events, no projector call", async () => {
  await createProjRows(db);
  const calls: { name: string; trx: unknown; events: readonly string[] }[] = [];
  attachProjectors(db, [insertingProjector("p", calls)]);
  await transact(db, clock, async (uow: UnitOfWork<Database, string>) => {
    await uow.trx.insertInto("items").values({ name: "a" }).execute();
  });
  expect(calls).toHaveLength(0);
});

test("attaching twice appends", async () => {
  await createProjRows(db);
  const calls: { name: string; trx: unknown; events: readonly string[] }[] = [];
  attachProjectors(db, [insertingProjector("A", calls)]);
  attachProjectors(db, [insertingProjector("B", calls)]);
  await transact(db, clock, async (uow: UnitOfWork<Database, string>) => {
    uow.recordEvent("e1");
  });
  expect(calls.map((call) => call.name)).toEqual(["A", "B"]);
});

test("projectors are per handle", async () => {
  await createProjRows(db);
  const other = await createTestStore<Database>({ modules: [itemsModule] });
  try {
    const calls: { name: string; trx: unknown; events: readonly string[] }[] = [];
    attachProjectors(db, [insertingProjector("p", calls)]);
    await transact(other.db, clock, async (uow: UnitOfWork<Database, string>) => {
      uow.recordEvent("e1");
    });
    expect(calls).toHaveLength(0);
  } finally {
    await other.dispose();
  }
});
