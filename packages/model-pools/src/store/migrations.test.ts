import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { poolsMigrations } from "./migrations.ts";
import type { PoolsTables } from "./schema.ts";

test("the pools migration creates the three pools tables", async () => {
  const store = await createTestStore<OutboxTables & PoolsTables>({ modules: [poolsMigrations] });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    const names = rows.rows.map((r) => r.name);
    expect(names).toEqual(
      expect.arrayContaining(["pool_orchestrator_models", "pool_agents", "pool_models"]),
    );
  } finally {
    await store.dispose();
  }
});
