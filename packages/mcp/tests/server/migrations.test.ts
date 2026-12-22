import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { mcpMigrations } from "../../src/server/migrations.ts";
import type { McpTables } from "../../src/server/schema.ts";

test("migration creates mcp_tool_calls and its session index", async () => {
  const { db } = await createTestStore<OutboxTables & McpTables>({ modules: [mcpMigrations] });
  const cols = await sql<{
    name: string;
  }>`select name from pragma_table_info('mcp_tool_calls')`.execute(db);
  expect(cols.rows.map((r) => r.name).toSorted()).toEqual(
    [
      "called_at",
      "duration_ms",
      "error_code",
      "id",
      "outcome",
      "project_id",
      "role",
      "session_id",
      "tool",
    ].toSorted(),
  );
  const idx = await sql<{ name: string }>`
    select name from sqlite_master where type = 'index' and name = 'mcp_tool_calls_session_called_at'
  `.execute(db);
  expect(idx.rows).toHaveLength(1);
});
