import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { decidersMigrations } from "./migrations.ts";
import type { DecidersTables } from "./schema.ts";

test("the deciders migration creates the four tables and two indexes", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type in ('table', 'index')
    `.execute(store.db);
    expect(rows.rows.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        "decider_entries",
        "decider_settings",
        "decider_effort_params",
        "decider_decisions",
        "decider_decisions_milestone",
        "decider_decisions_change",
      ]),
    );
  } finally {
    await store.dispose();
  }
});
