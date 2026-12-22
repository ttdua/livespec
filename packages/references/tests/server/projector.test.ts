import { expect, test } from "bun:test";
import { idOf, type DomainEvent } from "@livespec/contracts";
import { attachProjectors, transact, type OutboxTables, type UnitOfWork } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql, type Kysely } from "kysely";
import { referencesMigrations } from "../../src/store/migrations.ts";
import type { ReferencesTables } from "../../src/store/schema.ts";
import { fakeItemSource } from "../testing/fake-source.ts";
import type { IndexedItem, IndexOp, ItemSource } from "../../src/server/item-source.ts";
import { createReferencesProjector } from "../../src/server/projector.ts";

type DB = OutboxTables & ReferencesTables & { items: { id: string } };

const clock = { now: () => new Date(0) };

const itemsModule = {
  module: "items",
  migrations: {
    "202612090001_items_create": {
      up: async (trx: Kysely<unknown>) => {
        await sql`create table items (id text primary key)`.execute(trx);
      },
    },
  },
};

type ChangeEventType = "change.created" | "change.started" | "change.abandoned";

function event(type: ChangeEventType, project: string, changeId = "c1"): DomainEvent {
  const base = {
    id: idOf("event", `e-${type}-${changeId}`),
    occurredAt: new Date(0),
    projectId: idOf("project", project),
  };
  const changeIdValue = idOf("change", changeId);
  return type === "change.created"
    ? { ...base, type, payload: { changeId: changeIdValue, name: "n" } }
    : { ...base, type, payload: { changeId: changeIdValue } };
}

function upsert(version: number, id = "c1", title = `t${version}`): IndexOp {
  const item: IndexedItem = {
    kind: "change",
    id,
    version,
    title,
    path: "p",
    text: "t",
    state: "s",
    open: true,
    updatedAt: new Date(0),
  };
  return { op: "upsert", item };
}

async function setup(sources: readonly ItemSource<DB>[]) {
  const { db } = await createTestStore<DB>({ modules: [referencesMigrations, itemsModule] });
  attachProjectors(db, [createReferencesProjector<DB>(sources, (index) => index)]);
  return db;
}

const indexRows = (db: Kysely<DB>) =>
  db.selectFrom("reference_items").select(["project_id", "item_id", "version"]).execute();

test("Fake source upserts an item", async () => {
  const db = await setup([fakeItemSource("docs", { "change.created": () => [upsert(1)] })]);
  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    uow.recordEvent(event("change.created", "p1"));
  });
  expect(await indexRows(db)).toEqual([{ project_id: "p1", item_id: "c1", version: 1 }]);
  expect((await indexRows(db)).filter((r) => r.project_id === "p2")).toEqual([]);
});

test("Index and item commit together", async () => {
  const db = await setup([fakeItemSource("docs", { "change.created": () => [upsert(1)] })]);
  let seen: unknown[] = [];
  attachProjectors<DB, DomainEvent>(db, [
    {
      name: "reader",
      project: async (trx) => {
        seen = await trx.selectFrom("reference_items").selectAll().execute();
      },
    },
  ]);
  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    await uow.trx.insertInto("items").values({ id: "c1" }).execute();
    uow.recordEvent(event("change.created", "p1"));
  });
  expect(seen).toHaveLength(1);
  expect(await indexRows(db)).toHaveLength(1);
  expect(await db.selectFrom("items").selectAll().execute()).toHaveLength(1);
});

test("Rolled-back unit leaves no index entry", async () => {
  const db = await setup([fakeItemSource("docs", { "change.created": () => [upsert(1)] })]);
  const run = transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    uow.recordEvent(event("change.created", "p1"));
    throw new Error("boom");
  });
  await expect(run).rejects.toThrow("boom");
  expect(await indexRows(db)).toEqual([]);
});

test("Failing source rolls the unit back", async () => {
  const db = await setup([fakeItemSource("docs", { "change.created": () => new Error("x") })]);
  const run = transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    await uow.trx.insertInto("items").values({ id: "c1" }).execute();
    uow.recordEvent(event("change.created", "p1"));
  });
  await expect(run).rejects.toThrow("item source docs failed");
  expect(await db.selectFrom("items").selectAll().execute()).toEqual([]);
  expect(await indexRows(db)).toEqual([]);
});

test("Removal drops the item", async () => {
  const db = await setup([
    fakeItemSource("docs", {
      "change.created": () => [upsert(1)],
      "change.abandoned": () => [{ op: "remove", kind: "change", id: "c1" }],
    }),
  ]);
  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    uow.recordEvent(event("change.created", "p1"));
  });
  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    uow.recordEvent(event("change.abandoned", "p1"));
  });
  expect(await indexRows(db)).toEqual([]);
});

test("sources apply in order; later source wins", async () => {
  const db = await setup([
    fakeItemSource("a", { "change.created": () => [upsert(1)] }),
    fakeItemSource("b", { "change.created": () => [upsert(2)] }),
  ]);
  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    uow.recordEvent(event("change.created", "p1"));
  });
  expect(await indexRows(db)).toEqual([{ project_id: "p1", item_id: "c1", version: 2 }]);
});

test("events in one unit apply in order; last version wins", async () => {
  const db = await setup([
    fakeItemSource("docs", {
      "change.created": () => [upsert(1)],
      "change.started": () => [upsert(2)],
    }),
  ]);
  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    uow.recordEvent(event("change.created", "p1"));
    uow.recordEvent(event("change.started", "p1"));
  });
  expect(await indexRows(db)).toEqual([{ project_id: "p1", item_id: "c1", version: 2 }]);
});
