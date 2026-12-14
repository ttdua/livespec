import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { sessionsMigrations } from "./migrations.ts";
import type { SessionsTables } from "./schema.ts";

test("Migrations create the tables", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    const names = rows.rows.map((r) => r.name);
    for (const table of ["sessions", "session_milestones", "session_activity"]) {
      expect(names).toContain(table);
    }
  } finally {
    await store.dispose();
  }
});

test("The migration is named for the sessions module", () => {
  expect(sessionsMigrations.module).toBe("sessions");
  expect(Object.keys(sessionsMigrations.migrations)).toEqual([
    "202612200000_sessions_create_tables",
    "202612240000_sessions_brief",
  ]);
});
