import { isRecord } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { RuntimeReport } from "../domain/values.ts";
import { isStrings, parseJson } from "./json.ts";
import type { McpLibraryTables } from "./schema.ts";

export type StoredReport = { reportedAt: string; report: RuntimeReport };

const isServers = (v: unknown): v is RuntimeReport["servers"] =>
  Array.isArray(v) &&
  v.every((s) => isRecord(s) && typeof s.name === "string" && isStrings(s.tools));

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
          servers: parseJson(r.servers, `${owner} servers`, isServers),
          tools: parseJson(r.tools, `${owner} tools`, isStrings),
        },
      };
    },
  };
}
