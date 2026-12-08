import { expect, test } from "bun:test";
import { sql } from "kysely";
import { forgeMigrations } from "@livespec/forge";
import { migrateToLatest, storeMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { docsMigrations } from "./schema.ts";

test("Migration applies after earlier modules", async () => {
  await using store = await createTestStore({ modules: [forgeMigrations] });
  const applied = await migrateToLatest(store.db, [
    storeMigrations,
    forgeMigrations,
    docsMigrations,
  ]);
  expect(applied).toEqual(["202612070200_docs_create_tables"]);
  const { rows } = await sql<{ name: string }>`
    select name from sqlite_master where type = 'table' and name like '%docs_%' order by name
  `.execute(store.db);
  expect(rows.map((r) => r.name)).toEqual([
    "docs_delta_ops",
    "docs_items",
    "docs_locks",
    "docs_versions",
  ]);
  const forge = await sql`select count(*) as n from forge_connections`.execute(store.db);
  expect(forge.rows).toEqual([{ n: 0 }]);
});
