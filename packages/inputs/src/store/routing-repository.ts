import type { ChangeId, ProjectId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import type { Kysely } from "kysely";
import { sql, type Selectable } from "kysely";
import type { Routing, RoutingRecord } from "../domain/values.ts";
import type { Link } from "../domain/issue-links.ts";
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
  /** Returns the links that did not exist yet. */
  addLinks(p: ProjectId, m: string, links: readonly Link[]): Promise<readonly Link[]>;
  /** Returns the links deleted; kept links are never deleted. */
  removeLinks(p: ProjectId, m: string, links: readonly Link[]): Promise<readonly Link[]>;
  /** Marks links that exist as never to be removed. */
  keepLinks(p: ProjectId, m: string, links: readonly Link[]): Promise<void>;
  /** Linked issues of the project by change: distinct, ascending; one query. */
  changeIssues(p: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>;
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

type LinkMethods = Pick<
  RoutingRepository,
  "addLinks" | "removeLinks" | "keepLinks" | "changeIssues"
>;

function issueLinkQueries(db: Kysely<InputsDb>): LinkMethods {
  const row = (p: ProjectId, m: string, link: Link) => ({
    project_id: p,
    message_id: m,
    change_id: link.changeId,
    issue: link.issue,
  });
  return {
    async addLinks(p, m, links) {
      const added: Link[] = [];
      for (const link of links) {
        const result = await db
          .insertInto("routing_issue_links")
          .values(row(p, m, link))
          .onConflict((oc) => oc.doNothing())
          .executeTakeFirst();
        if (result.numInsertedOrUpdatedRows === 1n) added.push(link);
      }
      return added;
    },

    async removeLinks(p, m, links) {
      const removed: Link[] = [];
      for (const link of links) {
        const result = await db
          .deleteFrom("routing_issue_links")
          .where((eb) => eb.and(row(p, m, link)))
          .where("kept", "=", 0)
          .executeTakeFirst();
        if (result.numDeletedRows === 1n) removed.push(link);
      }
      return removed;
    },

    async keepLinks(p, m, links) {
      for (const link of links) {
        await db
          .updateTable("routing_issue_links")
          .set({ kept: 1 })
          .where((eb) => eb.and(row(p, m, link)))
          .execute();
      }
    },

    async changeIssues(p) {
      const rows = await db
        .selectFrom("routing_issue_links")
        .select(["change_id", "issue"])
        .distinct()
        .where("project_id", "=", p)
        .orderBy("change_id")
        .orderBy("issue")
        .execute();
      const byChange = Map.groupBy(rows, (r) => r.change_id);
      return new Map(
        [...byChange].map(([id, linked]) => [
          storedId("change", `issue links of ${p}`, id),
          linked.map((r) => r.issue),
        ]),
      );
    },
  };
}

export function sqliteRoutingRepository(db: Kysely<InputsDb>): RoutingRepository {
  return {
    ...issueLinkQueries(db),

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
