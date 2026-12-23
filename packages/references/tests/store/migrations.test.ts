import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { referencesMigrations } from "../../src/store/migrations.ts";
import type { ReferencesTables } from "../../src/store/schema.ts";

test("migration creates the items table and a trigram FTS table", async () => {
  const { db } = await createTestStore<OutboxTables & ReferencesTables>({
    modules: [referencesMigrations],
  });
  const { rows } = await sql<{ name: string; sql: string }>`
    select name, sql from sqlite_master where name in ('reference_items', 'reference_items_fts')
  `.execute(db);
  expect(rows.map((r) => r.name).toSorted()).toEqual(["reference_items", "reference_items_fts"]);
  expect(rows.find((r) => r.name === "reference_items_fts")?.sql).toContain("trigram");
});
