import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { mcpLibraryMigrations } from "../../src/store/migrations.ts";
import type { McpLibraryTables } from "../../src/store/schema.ts";

test("Migrations create the tables", async () => {
  const store = await createTestStore<OutboxTables & McpLibraryTables>({
    modules: [mcpLibraryMigrations],
  });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    const names = rows.rows.map((r) => r.name);
    for (const table of [
      "mcp_servers",
      "project_mcp_servers",
      "runtime_tool_reports",
      "runtime_tool_denials",
    ]) {
      expect(names).toContain(table);
    }
    const columns = await sql<{ name: string }>`pragma table_info(mcp_servers)`.execute(store.db);
    expect(columns.rows.map((c) => c.name)).toContain("check_variables");
  } finally {
    await store.dispose();
  }
});
