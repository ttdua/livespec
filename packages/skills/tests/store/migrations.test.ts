import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { skillsMigrations } from "../../src/store/migrations.ts";
import type { SkillsTables } from "../../src/store/schema.ts";

test("the skills migration creates the eight skills tables", async () => {
  const store = await createTestStore<OutboxTables & SkillsTables>({ modules: [skillsMigrations] });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    const names = rows.rows.map((r) => r.name);
    for (const table of [
      "skill_sources",
      "skills",
      "skill_versions",
      "skill_files",
      "project_skill_settings",
      "skill_deliveries",
      "skill_delivery_items",
      "skill_delivery_warnings",
    ]) {
      expect(names).toContain(table);
    }
  } finally {
    await store.dispose();
  }
});
