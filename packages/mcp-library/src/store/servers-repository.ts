import { isOneOf, isRecord } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import { CHECK_OUTCOMES } from "../domain/check-outcomes.ts";
import type { ServerCheck, ServerDefinition, ServerTransport, ToolInfo } from "../domain/values.ts";
import { isStrings, parseJson } from "./json.ts";
import type { McpLibraryTables, McpServersTable } from "./schema.ts";

export type StoredServer = ServerDefinition & { check: ServerCheck | null };

const isTransport = (v: unknown): v is ServerTransport =>
  isRecord(v) &&
  ((v.kind === "stdio" && typeof v.command === "string" && isStrings(v.args)) ||
    (v.kind === "http" &&
      typeof v.url === "string" &&
      isRecord(v.headers) &&
      Object.values(v.headers).every((h) => typeof h === "string")));

const isTools = (v: unknown): v is ToolInfo[] =>
  Array.isArray(v) &&
  v.every((t) => isRecord(t) && typeof t.name === "string" && typeof t.description === "string");

function toCheck(r: McpServersTable): ServerCheck | null {
  if (r.check_outcome === null) return null;
  const owner = `mcp_servers ${r.name}`;
  if (!isOneOf(CHECK_OUTCOMES, r.check_outcome)) {
    throw new Error(`corrupt ${owner} check_outcome: ${r.check_outcome}`);
  }
  const required = (column: string, value: string | null): string => {
    if (value === null) throw new Error(`corrupt ${owner} ${column}: missing`);
    return value;
  };
  const message = required("check_message", r.check_message);
  const missing = required("check_missing", r.check_missing);
  const tools = required("check_tools", r.check_tools);
  const checkedAt = required("checked_at", r.checked_at);
  return {
    outcome: r.check_outcome,
    message,
    missing: parseJson(missing, `${owner} check_missing`, isStrings),
    tools: parseJson(tools, `${owner} check_tools`, isTools),
    checkedAt,
  };
}

const toServer = (r: McpServersTable): StoredServer => ({
  name: r.name,
  transport: parseJson(r.transport, `mcp_servers ${r.name} transport`, isTransport),
  variables: parseJson(r.variables, `mcp_servers ${r.name} variables`, isStrings),
  check: toCheck(r),
});

const noCheck = {
  check_outcome: null,
  check_message: null,
  check_missing: null,
  check_tools: null,
  checked_at: null,
} as const;

export function serversRepository(db: Kysely<OutboxTables & McpLibraryTables>) {
  return {
    async insertServer(d: ServerDefinition): Promise<void> {
      await db
        .insertInto("mcp_servers")
        .values({
          name: d.name,
          transport: JSON.stringify(d.transport),
          variables: JSON.stringify(d.variables),
          ...noCheck,
        })
        .execute();
    },

    /** In-place UPDATE (never delete+insert, which would cascade opt-ins); clears the check. */
    async updateServer(d: ServerDefinition): Promise<void> {
      await db
        .updateTable("mcp_servers")
        .set({
          transport: JSON.stringify(d.transport),
          variables: JSON.stringify(d.variables),
          ...noCheck,
        })
        .where("name", "=", d.name)
        .execute();
    },

    /** Deletes the server and returns the project ids that had opted in (opt-ins cascade). */
    async deleteServer(name: string): Promise<readonly string[]> {
      const optedIn = await db
        .selectFrom("project_mcp_servers")
        .select("project_id")
        .where("server_name", "=", name)
        .orderBy("project_id")
        .execute();
      await db.deleteFrom("mcp_servers").where("name", "=", name).execute();
      return optedIn.map((r) => r.project_id);
    },

    async serverByName(name: string): Promise<StoredServer | undefined> {
      const row = await db
        .selectFrom("mcp_servers")
        .selectAll()
        .where("name", "=", name)
        .executeTakeFirst();
      return row === undefined ? undefined : toServer(row);
    },

    async servers(): Promise<readonly StoredServer[]> {
      const rows = await db.selectFrom("mcp_servers").selectAll().orderBy("name").execute();
      return rows.map(toServer);
    },

    async saveCheck(name: string, c: ServerCheck): Promise<void> {
      await db
        .updateTable("mcp_servers")
        .set({
          check_outcome: c.outcome,
          check_message: c.message,
          check_missing: JSON.stringify(c.missing),
          check_tools: JSON.stringify(c.tools),
          checked_at: c.checkedAt,
        })
        .where("name", "=", name)
        .execute();
    },
  };
}
