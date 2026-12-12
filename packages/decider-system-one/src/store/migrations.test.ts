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
    const names = rows.rows.map((r) => r.name);
    for (const expected of [
      "decider_entries",
      "decider_settings",
      "decider_effort_params",
      "decider_decisions",
      "decider_decisions_milestone",
      "decider_decisions_change",
    ]) {
      expect(names).toContain(expected);
    }
  } finally {
    await store.dispose();
  }
});

test("the milestone dedupe index is unique and partial, and the change index exists", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const rows = await sql<{ name: string; sql: string }>`
      select name, sql from sqlite_master where type = 'index' and name like 'decider_decisions_%'
    `.execute(store.db);
    const byName = new Map(rows.rows.map((r) => [r.name, r.sql.toLowerCase()]));
    const milestone = byName.get("decider_decisions_milestone") ?? "";
    expect(milestone).toContain("unique");
    expect(milestone).toContain("where milestone_id is not null");
    const change = byName.get("decider_decisions_change") ?? "";
    expect(change).toContain("change_id");
    expect(change).toContain("occurred_at");
  } finally {
    await store.dispose();
  }
});
