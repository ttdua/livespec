import type { PhaseKind, SessionRole } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Limits } from "../domain/values.ts";
import { isStrings, parseJson } from "./json.ts";
import type { McpLibraryTables } from "./schema.ts";

export type StoredOptIn = Limits & { serverName: string };

const encode = (v: readonly string[] | null): string | null =>
  v === null ? null : JSON.stringify(v);

const decode = <T extends string>(text: string | null, owner: string): readonly T[] | null =>
  text === null ? null : (parseJson(text, owner, isStrings) as T[]);

export function optInsRepository(db: Kysely<McpLibraryTables>) {
  return {
    async upsertOptIn(projectId: string, serverName: string, l: Limits): Promise<void> {
      const values = { roles: encode(l.roles), phase_kinds: encode(l.phaseKinds) };
      await db
        .insertInto("project_mcp_servers")
        .values({ project_id: projectId, server_name: serverName, ...values })
        .onConflict((oc) => oc.columns(["project_id", "server_name"]).doUpdateSet(values))
        .execute();
    },

    async deleteOptIn(projectId: string, serverName: string): Promise<void> {
      await db
        .deleteFrom("project_mcp_servers")
        .where("project_id", "=", projectId)
        .where("server_name", "=", serverName)
        .execute();
    },

    async optInsFor(projectId: string): Promise<readonly StoredOptIn[]> {
      const rows = await db
        .selectFrom("project_mcp_servers")
        .selectAll()
        .where("project_id", "=", projectId)
        .orderBy("server_name")
        .execute();
      return rows.map((r) => {
        const owner = `project_mcp_servers ${r.project_id}/${r.server_name}`;
        return {
          serverName: r.server_name,
          roles: decode<SessionRole>(r.roles, `${owner} roles`),
          phaseKinds: decode<PhaseKind>(r.phase_kinds, `${owner} phase_kinds`),
        };
      });
    },
  };
}
