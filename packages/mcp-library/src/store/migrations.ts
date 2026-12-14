import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const mcpLibraryMigrations: ModuleMigrations = {
  module: "mcplibrary",
  migrations: {
    "202612150000_mcplibrary_create_tables": {
      up: async (trx) => {
        await sql`
          create table mcp_servers (
            name text primary key,
            transport text not null,
            variables text not null,
            check_outcome text,
            check_message text,
            check_missing text,
            check_tools text,
            checked_at text
          )
        `.execute(trx);
        await sql`
          create table project_mcp_servers (
            project_id text not null,
            server_name text not null references mcp_servers (name) on delete cascade,
            roles text,
            phase_kinds text,
            primary key (project_id, server_name)
          )
        `.execute(trx);
        await sql`
          create table runtime_tool_reports (
            agent_id text primary key,
            reported_at text not null,
            servers text not null,
            tools text not null
          )
        `.execute(trx);
        await sql`
          create table runtime_tool_denials (
            project_id text not null,
            role text not null,
            kind text not null,
            name text not null,
            primary key (project_id, role, kind, name)
          )
        `.execute(trx);
      },
    },
    "202612150100_mcplibrary_add_check_variables": {
      up: async (trx) => {
        await sql`alter table mcp_servers add column check_variables text`.execute(trx);
      },
    },
  },
};
