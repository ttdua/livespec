import { expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { createRegistry, defineEntry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { createModels } from "@earendil-works/pi-ai/models";
import { sql, type Generated } from "kysely";
import { openStore } from "../src/connection";
import type { ModuleMigrations } from "../src/migrations";
import type { OutboxTables } from "../src/outbox/schema";
import { createTestStore } from "./testing";
import { transact, type UnitOfWork } from "../src/transaction";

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

const NoteEntry = defineEntry<{ text: string }>("livespec.test-note");
const APPLICATION_TABLES = new Set([
  "items",
  "store_effects",
  "kysely_migration",
  "kysely_migration_lock",
  "sqlite_sequence",
]);
const clock = { now: () => new Date(1_700_000_000_000) };

async function openPiDurable(path: string) {
  const storage = await openNodeSqliteStorage(path, { prefix: "pi_" });
  const harness = await Harness.open(
    storage,
    { models: createModels(), registry: createRegistry() },
    ctx,
  );
  return { storage, harness };
}

test("application and pi-durable tables coexist and persist", async () => {
  const store = await createTestStore<Database>({ modules: [itemsModule] });
  try {
    await transact(store.db, clock, async (uow: UnitOfWork<Database, never>) => {
      await uow.trx.insertInto("items").values({ name: "first" }).execute();
      await uow.enqueueEffect({ kind: "test.effect", idempotencyKey: "k1", payload: {} });
    });

    const first = await openPiDurable(store.path);
    const root = await first.harness.root(ctx);
    await root.commit((tx) => tx.appendEntry(NoteEntry, root.id, { data: { text: "hello" } }), ctx);
    const before = (await root.entries({ order: "ascending" }, 100, undefined, ctx)).items.filter(
      (e) => NoteEntry.is(e),
    );
    expect(before).toHaveLength(1);

    // The application store keeps working while pi-durable is open.
    await store.db.insertInto("items").values({ name: "second" }).execute();

    await first.harness.close(ctx);
    await first.storage.close(ctx);
    await store.db.destroy();

    const reopened = openStore<Database>(store.path);
    const second = await openPiDurable(store.path);
    try {
      const items = await reopened.selectFrom("items").selectAll().execute();
      expect(items).toHaveLength(2);
      const effects = await reopened.selectFrom("store_effects").selectAll().execute();
      expect(effects.map((e) => e.idempotency_key)).toEqual(["k1"]);

      const reopenedRoot = await second.harness.root(ctx);
      const notes = (
        await reopenedRoot.entries({ order: "ascending" }, 100, undefined, ctx)
      ).items.filter((e) => NoteEntry.is(e));
      expect(notes.map((e) => e.data)).toEqual([{ text: "hello" }]);

      const rows = await sql<{ name: string }>`
        select name from sqlite_master where type = 'table'
      `.execute(reopened);
      const names = rows.rows.map((row) => row.name);
      for (const table of ["items", "store_effects", "kysely_migration"])
        expect(names).toContain(table);
      expect(names.some((name) => name.startsWith("pi_"))).toBe(true);
      const foreign = names.filter((n) => !APPLICATION_TABLES.has(n) && !n.startsWith("pi_"));
      expect(foreign).toEqual([]);
    } finally {
      await second.harness.close(ctx);
      await second.storage.close(ctx);
      await reopened.destroy();
    }
  } finally {
    await store.dispose();
  }
});
