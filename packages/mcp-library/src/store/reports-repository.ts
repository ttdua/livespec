import { parseStoredJson, type OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import * as v from "valibot";
import type { RuntimeReport } from "../domain/values.ts";
import { stringList } from "./json.ts";
import type { McpLibraryTables } from "./schema.ts";

export type StoredReport = { reportedAt: string; report: RuntimeReport };

const serversSchema = v.array(v.object({ name: v.string(), tools: stringList }));

export function reportsRepository(db: Kysely<OutboxTables & McpLibraryTables>) {
  return {
    /** Replaces any earlier report of the agent. */
    async saveReport(agentId: string, reportedAt: string, report: RuntimeReport): Promise<void> {
      const values = {
        reported_at: reportedAt,
        servers: JSON.stringify(report.servers),
        tools: JSON.stringify(report.tools),
      };
      await db
        .insertInto("runtime_tool_reports")
        .values({ agent_id: agentId, ...values })
        .onConflict((oc) => oc.column("agent_id").doUpdateSet(values))
        .execute();
    },

    async report(agentId: string): Promise<StoredReport | undefined> {
      const r = await db
        .selectFrom("runtime_tool_reports")
        .selectAll()
        .where("agent_id", "=", agentId)
        .executeTakeFirst();
      if (r === undefined) return undefined;
      const owner = `runtime_tool_reports ${r.agent_id}`;
      return {
        reportedAt: r.reported_at,
        report: {
          servers: parseStoredJson(serversSchema, r.servers, `${owner} servers`),
          tools: parseStoredJson(stringList, r.tools, `${owner} tools`),
        },
      };
    },
  };
}
