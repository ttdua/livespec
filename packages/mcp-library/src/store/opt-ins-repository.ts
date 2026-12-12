import { isOneOf, PHASE_KINDS, SESSION_ROLES } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { Limits } from "../domain/values.ts";
import { isStrings, parseJson } from "./json.ts";
import type { McpLibraryTables } from "./schema.ts";

export type StoredOptIn = Limits & { serverName: string };

const encode = (v: readonly string[] | null): string | null =>
  v === null ? null : JSON.stringify(v);

const decode = <const T extends readonly string[]>(
  allowed: T,
  text: string | null,
  owner: string,
): readonly T[number][] | null => {
  if (text === null) return null;
  const isKnown = (v: unknown): v is T[number][] =>
    isStrings(v) && v.every((x) => isOneOf(allowed, x));
  return parseJson(text, owner, isKnown);
};

export function optInsRepository(db: Kysely<OutboxTables & McpLibraryTables>) {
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
          roles: decode(SESSION_ROLES, r.roles, `${owner} roles`),
          phaseKinds: decode(PHASE_KINDS, r.phase_kinds, `${owner} phase_kinds`),
        };
      });
    },
  };
}
