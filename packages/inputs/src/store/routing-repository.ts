import type { ProjectId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import type { Routing, RoutingRecord } from "../domain/values.ts";
import { currentRouting } from "../domain/routing.ts";
import { columnsToRouting, parseEvidence, routingToColumns } from "./rows.ts";
import type { InputsTables } from "./schema.ts";

export interface RoutingRepository {
  /** `false` when the key already exists. */
  insert(r: Omit<RoutingRecord, "redirects" | "current">): Promise<boolean>;
  find(p: ProjectId, m: string): Promise<RoutingRecord | undefined>;
  /** `false` when no record exists. */
  appendRedirect(p: ProjectId, m: string, r: Routing, at: Date): Promise<boolean>;
}

export function sqliteRoutingRepository(db: Kysely<InputsTables>): RoutingRepository {
  return {
    async insert(r) {
      const inserted = await db
        .insertInto("routing_records")
        .values({
          project_id: r.projectId,
          message_id: r.messageId,
          ...routingToColumns(r.routing),
          reason: r.reason,
          evidence: JSON.stringify(r.evidence),
          at: r.at.getTime(),
        })
        .onConflict((oc) => oc.columns(["project_id", "message_id"]).doNothing())
        .executeTakeFirst();
      return inserted.numInsertedOrUpdatedRows === 1n;
    },

    async find(p, m) {
      const row = await db
        .selectFrom("routing_records")
        .selectAll()
        .where("project_id", "=", p)
        .where("message_id", "=", m)
        .executeTakeFirst();
      if (row === undefined) return undefined;
      const owner = `${p}/${m}`;
      const redirectRows = await db
        .selectFrom("routing_redirects")
        .selectAll()
        .where("project_id", "=", p)
        .where("message_id", "=", m)
        .orderBy("seq")
        .execute();
      const routing = columnsToRouting(owner, row);
      const redirects = redirectRows.map((x) => ({
        ...columnsToRouting(owner, x),
        at: new Date(x.at),
      }));
      return {
        projectId: p,
        messageId: m,
        routing,
        reason: row.reason,
        evidence: parseEvidence(owner, row.evidence),
        at: new Date(row.at),
        redirects,
        current: currentRouting({ routing, redirects }),
      };
    },

    async appendRedirect(p, m, r, at) {
      const exists = await db
        .selectFrom("routing_records")
        .select("message_id")
        .where("project_id", "=", p)
        .where("message_id", "=", m)
        .executeTakeFirst();
      if (exists === undefined) return false;
      await db
        .insertInto("routing_redirects")
        .values({
          project_id: p,
          message_id: m,
          seq: sql<number>`(select coalesce(max(seq), 0) + 1 from routing_redirects where project_id = ${p} and message_id = ${m})`,
          ...routingToColumns(r),
          at: at.getTime(),
        })
        .execute();
      return true;
    },
  };
}
