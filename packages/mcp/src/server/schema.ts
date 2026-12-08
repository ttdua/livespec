import type { Generated } from "kysely";

/** Row of `mcp_tool_calls`. `called_at` is epoch milliseconds. No arguments or results are stored. */
export interface McpToolCallsTable {
  id: Generated<number>;
  session_id: string;
  project_id: string;
  role: string;
  tool: string;
  outcome: string;
  error_code: string | null;
  duration_ms: number;
  called_at: number;
}

export interface McpTables {
  mcp_tool_calls: McpToolCallsTable;
}
