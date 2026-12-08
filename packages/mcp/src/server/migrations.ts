import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const mcpMigrations: ModuleMigrations = {
  module: "mcp",
  migrations: {
    "202612110000_mcp_create_tables": {
      up: async (trx) => {
        await sql`
          create table mcp_tool_calls (
            id integer primary key autoincrement,
            session_id text not null,
            project_id text not null,
            role text not null,
            tool text not null,
            outcome text not null,
            error_code text,
            duration_ms integer not null,
            called_at integer not null
          )
        `.execute(trx);
        await sql`
          create index mcp_tool_calls_session_called_at on mcp_tool_calls (session_id, called_at)
        `.execute(trx);
      },
    },
  },
};
