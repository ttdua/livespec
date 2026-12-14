import { parseStoredJson, type OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import * as v from "valibot";
import { CHECK_OUTCOMES } from "../domain/check-outcomes.ts";
import type { ServerCheck, ServerDefinition } from "../domain/values.ts";
import { parseStored, stringList } from "./json.ts";
import type { McpLibraryTables, McpServersTable } from "./schema.ts";

export type StoredServer = ServerDefinition & { check: ServerCheck | null };

const transportSchema = v.variant("kind", [
  v.object({ kind: v.literal("stdio"), command: v.string(), args: stringList }),
  v.object({ kind: v.literal("http"), url: v.string(), headers: v.record(v.string(), v.string()) }),
]);

const toolsSchema = v.array(v.object({ name: v.string(), description: v.string() }));

const variablesSchema = v.array(
  v.object({ name: v.string(), resolution: v.picklist(["environment", "keychain", "missing"]) }),
);

const outcomeSchema = v.picklist(CHECK_OUTCOMES);

function toCheck(r: McpServersTable): ServerCheck | null {
  if (r.check_outcome === null) return null;
  const owner = `mcp_servers ${r.name}`;
  const outcome = parseStored(outcomeSchema, r.check_outcome, `${owner} check_outcome`);
  const required = (column: string, value: string | null): string => {
    if (value === null) throw new Error(`corrupt ${owner} ${column}: missing`);
    return value;
  };
  const message = required("check_message", r.check_message);
  const missing = required("check_missing", r.check_missing);
  const tools = required("check_tools", r.check_tools);
  const checkedAt = required("checked_at", r.checked_at);
  return {
    outcome,
    message,
    missing: parseStoredJson(stringList, missing, `${owner} check_missing`),
    variables:
      r.check_variables === null
        ? []
        : parseStoredJson(variablesSchema, r.check_variables, `${owner} check_variables`),
    tools: parseStoredJson(toolsSchema, tools, `${owner} check_tools`),
    checkedAt,
  };
}

const toServer = (r: McpServersTable): StoredServer => ({
  name: r.name,
  transport: parseStoredJson(transportSchema, r.transport, `mcp_servers ${r.name} transport`),
  variables: parseStoredJson(stringList, r.variables, `mcp_servers ${r.name} variables`),
  check: toCheck(r),
});

const noCheck = {
  check_outcome: null,
  check_message: null,
  check_missing: null,
  check_tools: null,
  check_variables: null,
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
          check_variables: JSON.stringify(c.variables),
          checked_at: c.checkedAt,
        })
        .where("name", "=", name)
        .execute();
    },
  };
}
