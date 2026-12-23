import { afterEach, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { usageMigrations } from "../../src/store/migrations.ts";
import type { UsageTables } from "../../src/store/schema.ts";

type Db = OutboxTables & UsageTables;
let store: Awaited<ReturnType<typeof createTestStore<Db>>>;
afterEach(() => store.dispose());

test("creates the nine usage tables and records the migration", async () => {
  store = await createTestStore<Db>({ modules: [usageMigrations] });
  const tables = await sql<{
    name: string;
  }>`select name from sqlite_master where type = 'table'`.execute(store.db);
  const names = tables.rows.map((r) => r.name);
  for (const t of [
    "usage_records",
    "usage_change_events",
    "usage_requests",
    "usage_reviews",
    "usage_unit_attempts",
    "usage_decisions",
    "usage_prices",
    "usage_aliases",
    "usage_settings",
  ]) {
    expect(names).toContain(t);
  }
  const done = await sql<{ name: string }>`select name from kysely_migration`.execute(store.db);
  expect(done.rows.map((r) => r.name)).toContain("202612100100_usage_create_tables");
});

test("usage_settings refuses a retention outside 1..3650", async () => {
  store = await createTestStore<Db>({ modules: [usageMigrations] });
  for (const days of [0, 3651]) {
    await expect(
      sql`insert into usage_settings (id, retention_days, version, updated_at) values (1, ${days}, 1, 0)`.execute(
        store.db,
      ),
    ).rejects.toThrow(/CHECK/i);
  }
});
