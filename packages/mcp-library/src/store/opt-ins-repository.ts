import { PHASE_KINDS, SESSION_ROLES } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import * as v from "valibot";
import type { Limits } from "../domain/values.ts";
import { parseJson } from "./json.ts";
import type { McpLibraryTables } from "./schema.ts";

export type StoredOptIn = Limits & { serverName: string };

const encode = (list: readonly string[] | null): string | null =>
  list === null ? null : JSON.stringify(list);

const rolesSchema = v.array(v.picklist(SESSION_ROLES));
const phaseKindsSchema = v.array(v.picklist(PHASE_KINDS));

const decode = <S extends v.GenericSchema>(
  schema: S,
  text: string | null,
  owner: string,
): v.InferOutput<S> | null => (text === null ? null : parseJson(schema, text, owner));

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
          roles: decode(rolesSchema, r.roles, `${owner} roles`),
          phaseKinds: decode(phaseKindsSchema, r.phase_kinds, `${owner} phase_kinds`),
        };
      });
    },
  };
}
