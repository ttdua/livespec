import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { poolsMigrations } from "../../src/store/migrations.ts";
import type { PoolsTables } from "../../src/store/schema.ts";

test("the pools migration creates the pools tables", async () => {
  const store = await createTestStore<OutboxTables & PoolsTables>({ modules: [poolsMigrations] });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    const names = rows.rows.map((r) => r.name);
    for (const table of [
      "pool_orchestrator_models",
      "pool_agents",
      "pool_models",
      "pool_orchestrator_providers",
    ]) {
      expect(names).toContain(table);
    }
  } finally {
    await store.dispose();
  }
});
