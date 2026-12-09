import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { mcpLibraryMigrations } from "./migrations.ts";
import type { McpLibraryTables } from "./schema.ts";

test("Migrations create the tables", async () => {
  const store = await createTestStore<OutboxTables & McpLibraryTables>({
    modules: [mcpLibraryMigrations],
  });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    expect(rows.rows.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        "mcp_servers",
        "project_mcp_servers",
        "runtime_tool_reports",
        "runtime_tool_denials",
      ]),
    );
  } finally {
    await store.dispose();
  }
});
