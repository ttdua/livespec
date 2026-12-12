import type { ProjectId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import { sql, type Selectable } from "kysely";
import type { Routing, RoutingRecord } from "../domain/values.ts";
import { currentRouting } from "../domain/routing.ts";
import { columnsToRouting, parseEvidence, routingToColumns } from "./rows.ts";
import type { InputsDb, InputsTables } from "./schema.ts";

export interface RoutingRepository {
  /** `false` when the key already exists. */
  insert(r: Omit<RoutingRecord, "redirects" | "current">): Promise<boolean>;
  find(p: ProjectId, m: string): Promise<RoutingRecord | undefined>;
  /** Records of `p` among `messageIds`, with redirects; absent ids are missing from the map. */
  findMany(
    p: ProjectId,
    messageIds: readonly string[],
  ): Promise<ReadonlyMap<string, RoutingRecord>>;
  /** `false` when no record exists. */
  appendRedirect(p: ProjectId, m: string, r: Routing, at: Date): Promise<boolean>;
}

type RecordRow = Selectable<InputsTables["routing_records"]>;
type RedirectRow = Selectable<InputsTables["routing_redirects"]>;

function toRecord(
  p: ProjectId,
  row: RecordRow,
  redirectRows: readonly RedirectRow[],
): RoutingRecord {
  const owner = `${p}/${row.message_id}`;
  const routing = columnsToRouting(owner, row);
  const redirects = redirectRows.map((x) => ({
    ...columnsToRouting(owner, x),
    at: new Date(x.at),
  }));
  return {
    projectId: p,
    messageId: row.message_id,
    routing,
    reason: row.reason,
    evidence: parseEvidence(owner, row.evidence),
    at: new Date(row.at),
    redirects,
    current: currentRouting({ routing, redirects }),
  };
}

export function sqliteRoutingRepository(db: Kysely<InputsDb>): RoutingRepository {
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
      const redirectRows = await db
        .selectFrom("routing_redirects")
        .selectAll()
        .where("project_id", "=", p)
        .where("message_id", "=", m)
        .orderBy("seq")
        .execute();
      return toRecord(p, row, redirectRows);
    },

    async findMany(p, messageIds) {
      const found = new Map<string, RoutingRecord>();
      if (messageIds.length === 0) return found;
      const ids = [...new Set(messageIds)];
      const rows = await db
        .selectFrom("routing_records")
        .selectAll()
        .where("project_id", "=", p)
        .where("message_id", "in", ids)
        .execute();
      if (rows.length === 0) return found;
      const redirectRows = await db
        .selectFrom("routing_redirects")
        .selectAll()
        .where("project_id", "=", p)
        .where("message_id", "in", ids)
        .orderBy("message_id")
        .orderBy("seq")
        .execute();
      const byMessage = Map.groupBy(redirectRows, (x) => x.message_id);
      for (const row of rows) {
        found.set(row.message_id, toRecord(p, row, byMessage.get(row.message_id) ?? []));
      }
      return found;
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
