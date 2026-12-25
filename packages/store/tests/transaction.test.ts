import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import {
  idOf,
  type AppEventOf,
  type AppEventPayloads,
  type AppEventType,
  type DomainEvent,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { InMemoryEventBus, noopLogger } from "@livespec/contracts/fakes";
import { sql, type Generated, type Kysely } from "kysely";
import type { Clock } from "../src/clock";
import type { ModuleMigrations } from "../src/migrations";
import type { OutboxTables } from "../src/outbox/schema";
import { createTestStore, type TestStore } from "./testing";
import { attachProjectors, type Projector } from "../src/projectors";
import { transact, type UnitOfWork } from "../src/transaction";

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

async function markEffectDone(key: string): Promise<void> {
  await db
    .updateTable("store_effects")
    .set({ state: "done" })
    .where("idempotency_key", "=", key)
    .execute();
}

test("Committed work lists its rearmed effects", async () => {
  await transact(db, clock, async (uow: UnitOfWork<Database, never>) => {
    await uow.enqueueEffect(effect("finished"));
    await uow.enqueueEffect(effect("waiting"));
  });
  await markEffectDone("finished");
  const result = await transact(db, clock, async (uow: UnitOfWork<Database, never>) => {
    await uow.rearmEffect(effect("finished"));
    await uow.rearmEffect(effect("waiting"));
  });
  expect(result.enqueuedEffects.map((e) => e.idempotencyKey)).toEqual(["finished"]);
});

test("Rolled-back rearm changes nothing", async () => {
  await transact(db, clock, (uow: UnitOfWork<Database, never>) =>
    uow.enqueueEffect(effect("finished")),
  );
  await markEffectDone("finished");
  const boom = new Error("boom");
  const run = transact(db, clock, async (uow: UnitOfWork<Database, never>) => {
    await uow.rearmEffect(effect("finished"));
    throw boom;
  });
  expect(await run.catch((error: unknown) => error)).toBe(boom);
  expect(await db.selectFrom("store_effects").select("state").execute()).toEqual([
    { state: "done" },
  ]);
});

interface ProjectorCall {
  name: string;
  trx: unknown;
  events: readonly string[];
}

async function createProjRows(target: Kysely<Database>): Promise<void> {
  await sql`create table proj_rows (event text not null)`.execute(target);
}

async function projRows(target: Kysely<Database>): Promise<string[]> {
  const { rows } = await sql<{ event: string }>`select event from proj_rows`.execute(target);
  return rows.map((row) => row.event);
}

function insertingProjector(name: string, calls: ProjectorCall[]): Projector<Database, string> {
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
  const calls: ProjectorCall[] = [];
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
      project: async (trx) => {
        await sql`insert into proj_rows (event) values ('partial')`.execute(trx);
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
  const calls: ProjectorCall[] = [];
  attachProjectors(db, [insertingProjector("p", calls)]);
  await transact(db, clock, async (uow: UnitOfWork<Database, string>) => {
    await uow.trx.insertInto("items").values({ name: "a" }).execute();
  });
  expect(calls).toHaveLength(0);
});

test("attaching twice appends", async () => {
  await createProjRows(db);
  const calls: ProjectorCall[] = [];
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
    const calls: ProjectorCall[] = [];
    attachProjectors(db, [insertingProjector("p", calls)]);
    await transact(other.db, clock, async (uow: UnitOfWork<Database, string>) => {
      uow.recordEvent("e1");
    });
    expect(calls).toHaveLength(0);
  } finally {
    await other.dispose();
  }
});

function appEvent<T extends AppEventType>(type: T, payload: AppEventPayloads[T]): AppEventOf<T> {
  return { id: idOf("event", `event-${type}`), type, occurredAt: new Date(0), payload };
}

const a1 = appEvent("pools.changed", { scope: "orchestrator" });
const a2 = appEvent("forge.connection-changed", { connectionKey: "k" });

async function commitAndPublish(
  bus: InMemoryEventBus,
  work: (uow: UnitOfWork<Database, TestEvent>) => Promise<void>,
): Promise<void> {
  const r = await transact(db, clock, work);
  await publishAfterCommit(bus, r.appEvents, noopLogger);
}

test("returns app events separately in recording order", async () => {
  const result = await transact(db, clock, async (uow: UnitOfWork<Database, TestEvent>) => {
    uow.recordEvent({ type: "a" });
    uow.recordAppEvent(a1);
    uow.recordAppEvent(a2);
  });
  expect(result.events).toHaveLength(1);
  expect(result.appEvents).toEqual([a1, a2]);
});

test("rollback discards app events and publishes nothing", async () => {
  const bus = new InMemoryEventBus();
  const handler = mock(() => {});
  bus.subscribe("pools.changed", handler);
  await expect(
    commitAndPublish(bus, async (uow) => {
      uow.recordAppEvent(a1);
      throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  expect(handler).not.toHaveBeenCalled();
  expect(bus.published).toEqual([]);
});

test("committed app event reaches its subscriber", async () => {
  const bus = new InMemoryEventBus();
  const handler = mock((_event: unknown) => {});
  bus.subscribe("pools.changed", handler);
  await commitAndPublish(bus, async (uow) => {
    uow.recordAppEvent(a1);
  });
  expect(handler.mock.calls.map((c) => c[0])).toEqual([a1]);
});

test("app events do not reach projectors", async () => {
  const project = mock(async () => {});
  attachProjectors<Database, TestEvent>(db, [{ name: "spy", project }]);
  const result = await transact(db, clock, async (uow: UnitOfWork<Database, TestEvent>) => {
    uow.recordAppEvent(a1);
  });
  expect(project).not.toHaveBeenCalled();
  expect(result.events).toEqual([]);
});

test("channels cannot be mixed up", async () => {
  const domainEvent: DomainEvent = {
    id: idOf("event", "e1"),
    type: "project.added",
    occurredAt: new Date(0),
    projectId: idOf("project", "p1"),
    payload: { repo: { host: "h", owner: "o", name: "n" } },
  };
  await expect(
    transact(db, clock, async (uow: UnitOfWork<Database, DomainEvent>) => {
      // @ts-expect-error an app event is not a domain event
      uow.recordEvent(a1);
      // @ts-expect-error a domain event is not an app event
      uow.recordAppEvent(domainEvent);
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
});
