/** Row of `mcp_servers`; `transport`, `variables`, `check_missing`, `check_tools`, `check_variables` are JSON. */
export interface McpServersTable {
  name: string;
  transport: string;
  variables: string;
  check_outcome: string | null;
  check_message: string | null;
  check_missing: string | null;
  check_tools: string | null;
  check_variables: string | null;
  checked_at: string | null;
}

/** `roles` and `phase_kinds` are JSON arrays or null (no limit). */
export interface ProjectMcpServersTable {
  project_id: string;
  server_name: string;
  roles: string | null;
  phase_kinds: string | null;
}

export interface RuntimeToolReportsTable {
  agent_id: string;
  reported_at: string;
  servers: string;
  tools: string;
}

/** `role` is `*` for all roles. */
export interface RuntimeToolDenialsTable {
  project_id: string;
  role: string;
  kind: string;
  name: string;
}

export interface McpLibraryTables {
  mcp_servers: McpServersTable;
  project_mcp_servers: ProjectMcpServersTable;
  runtime_tool_reports: RuntimeToolReportsTable;
  runtime_tool_denials: RuntimeToolDenialsTable;
}
