import { isOneOf, SESSION_ROLES } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { Denial } from "../domain/values.ts";
import type { McpLibraryTables } from "./schema.ts";

const ALL_ROLES = "*";

export function denialsRepository(db: Kysely<OutboxTables & McpLibraryTables>) {
  return {
    /** Idempotent: an existing identical denial is kept. */
    async addDenial(projectId: string, d: Denial): Promise<void> {
      await db
        .insertInto("runtime_tool_denials")
        .values({ project_id: projectId, role: d.role ?? ALL_ROLES, kind: d.kind, name: d.name })
        .onConflict((oc) => oc.doNothing())
        .execute();
    },

    async removeDenial(projectId: string, d: Denial): Promise<void> {
      await db
        .deleteFrom("runtime_tool_denials")
        .where("project_id", "=", projectId)
        .where("role", "=", d.role ?? ALL_ROLES)
        .where("kind", "=", d.kind)
        .where("name", "=", d.name)
        .execute();
    },

    async denials(projectId: string): Promise<readonly Denial[]> {
      const rows = await db
        .selectFrom("runtime_tool_denials")
        .selectAll()
        .where("project_id", "=", projectId)
        .orderBy("role")
        .orderBy("kind")
        .orderBy("name")
        .execute();
      return rows.map((r) => {
        const owner = `runtime_tool_denials ${r.project_id}/${r.name}`;
        const role = r.role === ALL_ROLES ? null : r.role;
        if (role !== null && !isOneOf(SESSION_ROLES, role)) {
          throw new Error(`corrupt ${owner} role: ${r.role}`);
        }
        if (r.kind !== "server" && r.kind !== "tool") {
          throw new Error(`corrupt ${owner} kind: ${r.kind}`);
        }
        return { role, kind: r.kind, name: r.name };
      });
    },
  };
}
