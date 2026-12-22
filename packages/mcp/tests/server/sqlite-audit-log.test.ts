import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { mcpMigrations } from "../../src/server/migrations.ts";
import type { McpTables } from "../../src/server/schema.ts";
import { createSqliteAuditLog } from "../../src/server/sqlite-audit-log.ts";

test("SQLite audit log: records one call with a null error code", async () => {
  const { db } = await createTestStore<OutboxTables & McpTables>({ modules: [mcpMigrations] });
  const calledAt = new Date(1_700_000_000_123);
  await createSqliteAuditLog(db).record({
    sessionId: idOf("session", "s1"),
    projectId: idOf("project", "p1"),
    role: "main",
    tool: "get_status",
    outcome: "ok",
    durationMs: 7,
    calledAt,
  });
  const rows = await db.selectFrom("mcp_tool_calls").selectAll().execute();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    session_id: "s1",
    project_id: "p1",
    role: "main",
    tool: "get_status",
    outcome: "ok",
    error_code: null,
    duration_ms: 7,
    called_at: calledAt.getTime(),
  });
});

test("SQLite audit log: stores the error code when present", async () => {
  const { db } = await createTestStore<OutboxTables & McpTables>({ modules: [mcpMigrations] });
  await createSqliteAuditLog(db).record({
    sessionId: idOf("session", "s1"),
    projectId: idOf("project", "p1"),
    role: "main",
    tool: "x",
    outcome: "failed",
    errorCode: "not-found",
    durationMs: 1,
    calledAt: new Date(5),
  });
  const row = await db.selectFrom("mcp_tool_calls").select("error_code").executeTakeFirstOrThrow();
  expect(row.error_code).toBe("not-found");
});
