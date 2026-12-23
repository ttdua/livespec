import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql, type Kysely } from "kysely";
import type { IndexedItem } from "../../src/server/item-source.ts";
import { removeItem, upsertItem } from "../../src/store/item-index.ts";
import { titlesOf } from "../../src/store/search-queries.ts";
import { referencesMigrations } from "../../src/store/migrations.ts";
import type { ReferencesTables } from "../../src/store/schema.ts";

const p1 = idOf("project", "p1");
const p2 = idOf("project", "p2");

async function setup(): Promise<Kysely<ReferencesTables>> {
  const { db } = await createTestStore<OutboxTables & ReferencesTables>({
    modules: [referencesMigrations],
  });
  return db;
}

function item(over: Partial<IndexedItem> = {}): IndexedItem {
  return {
    kind: "change",
    id: "c1",
    version: 1,
    title: "First title",
    path: "a/b",
    text: "body",
    state: "open",
    open: true,
    updatedAt: new Date(1_700_000_000_000),
    ...over,
  };
}

async function ftsTitles(db: Kysely<ReferencesTables>): Promise<string[]> {
  const { rows } = await sql<{ title: string }>`select title from reference_items_fts`.execute(db);
  return rows.map((r) => r.title);
}

test("upserting twice keeps one row and one FTS row with the new data", async () => {
  const db = await setup();
  await upsertItem(db, p1, item());
  await upsertItem(db, p1, item({ version: 2, title: "Second title" }));
  const rows = await db.selectFrom("reference_items").selectAll().execute();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.version).toBe(2);
  expect(await ftsTitles(db)).toEqual(["Second title"]);
});

test("text is capped at 32000 characters", async () => {
  const db = await setup();
  await upsertItem(db, p1, item({ text: "x".repeat(40_000) }));
  const row = await db.selectFrom("reference_items").select("text").executeTakeFirstOrThrow();
  expect(row.text).toHaveLength(32_000);
});

test("removing an absent item does not fail", async () => {
  const db = await setup();
  await removeItem(db, p1, "change", "nope");
});

test("projects are independent", async () => {
  const db = await setup();
  await upsertItem(db, p1, item());
  await upsertItem(db, p2, item());
  await removeItem(db, p1, "change", "c1");
  const rows = await db.selectFrom("reference_items").select("project_id").execute();
  expect(rows.map((r) => r.project_id)).toEqual(["p2"]);
  expect(await ftsTitles(db)).toHaveLength(1);
});

test("open is stored as 1/0 and updated_at as epoch ms", async () => {
  const db = await setup();
  await upsertItem(db, p1, item({ open: true }));
  await upsertItem(db, p1, item({ id: "c2", open: false }));
  const rows = await db.selectFrom("reference_items").selectAll().orderBy("item_id").execute();
  expect(rows.map((r) => r.open)).toEqual([1, 0]);
  expect(rows[0]?.updated_at).toBe(1_700_000_000_000);
});

test("a stored item with an unknown kind is refused, naming the project and item", async () => {
  const db = await setup();
  await sql`pragma ignore_check_constraints = on`.execute(db);
  await sql`
    insert into reference_items (project_id, kind, item_id, version, title, path, text, state, open, updated_at)
    values ('p1', 'bogus', 'x1', 1, 't', 'p', 'b', 'open', 1, 0)
  `.execute(db);
  await expect(titlesOf(db, p1)).rejects.toThrow(
    "corrupt reference_items row for project p1 item x1: unknown kind bogus",
  );
});
