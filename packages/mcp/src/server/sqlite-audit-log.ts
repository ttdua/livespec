import type { Kysely } from "kysely";
import type { AuditLog } from "../ports.ts";
import type { McpTables } from "./schema.ts";

export function createSqliteAuditLog(db: Kysely<McpTables>): AuditLog {
  return {
    async record(r) {
      await db
        .insertInto("mcp_tool_calls")
        .values({
          session_id: r.sessionId,
          project_id: r.projectId,
          role: r.role,
          tool: r.tool,
          outcome: r.outcome,
          error_code: r.errorCode ?? null,
          duration_ms: r.durationMs,
          called_at: r.calledAt.getTime(),
        })
        .execute();
    },
  };
}
