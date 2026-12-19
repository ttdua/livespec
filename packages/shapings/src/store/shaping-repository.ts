import type { ChangeId, ShapingId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ShapingSource } from "../domain/shaping.ts";
import type { FindingCounts, ShapingRepository } from "../server/ports.ts";
import {
  findingToRow,
  relatedToRow,
  rowToFinding,
  rowToRelated,
  rowToShaping,
  rowToSource,
  rowToStep,
  shapingToRow,
  sourceRowToRow,
  sourceToRow,
  stepToRow,
} from "./rows.ts";
import type { ShapingsDb } from "./schema.ts";

const sourceIdentity = (s: ShapingSource): string =>
  s.kind === "issue" ? `i${s.number}` : s.kind === "message" ? `m${s.messageId}` : `r${s.ref}`;

export function sqliteShapingRepository(db: Kysely<ShapingsDb>): ShapingRepository {
  const sourceRows = (id: string) =>
    db
      .selectFrom("shaping_source")
      .selectAll()
      .where("shaping_id", "=", id)
      .orderBy("seq", "asc")
      .execute();

  return {
    async get(id) {
      const row = await db
        .selectFrom("shaping")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToShaping(row);
    },
    async byKey(projectId, key) {
      const row = await db
        .selectFrom("shaping")
        .selectAll()
        .where("project_id", "=", projectId)
        .where("idempotency_key", "=", key)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToShaping(row);
    },
    async byProject(projectId) {
      const rows = await db
        .selectFrom("shaping")
        .selectAll()
        .where("project_id", "=", projectId)
        .orderBy("opened_at", "asc")
        .orderBy("id", "asc")
        .execute();
      return rows.map(rowToShaping);
    },
    async countActive() {
      const row = await db
        .selectFrom("shaping")
        .select((eb) => eb.fn.countAll<number>().as("n"))
        .where("stage", "=", "active")
        .executeTakeFirstOrThrow();
      return row.n;
    },
    async queuedOldestFirst(limit) {
      if (limit <= 0) return [];
      const rows = await db
        .selectFrom("shaping")
        .selectAll()
        .where("stage", "=", "queued")
        .orderBy("opened_at", "asc")
        .orderBy("id", "asc")
        .limit(limit)
        .execute();
      return rows.map(rowToShaping);
    },
    async insert(shaping, sources, key) {
      await db.insertInto("shaping").values(shapingToRow(shaping, key)).execute();
      if (sources.length === 0) return;
      await db
        .insertInto("shaping_source")
        .values(sources.map((s) => sourceToRow(s, shaping.id)))
        .execute();
    },
    async save(shaping, expectedVersion) {
      const { id: _id, idempotency_key: _key, ...set } = shapingToRow(shaping, undefined);
      const updated = await db
        .updateTable("shaping")
        .set(set)
        .where("id", "=", shaping.id)
        .where("version", "=", expectedVersion)
        .executeTakeFirst();
      return updated.numUpdatedRows !== 0n;
    },
    async addSources(rows) {
      if (rows.length === 0) return;
      await db.insertInto("shaping_source").values(rows.map(sourceRowToRow)).execute();
    },
    async sources(id) {
      return (await sourceRows(id)).map(rowToSource);
    },
    async sourcesOf(ids) {
      const out = new Map<ShapingId, ShapingSource[]>();
      if (ids.length === 0) return out;
      const rows = await db
        .selectFrom("shaping_source")
        .selectAll()
        .where("shaping_id", "in", ids)
        .orderBy("shaping_id", "asc")
        .orderBy("seq", "asc")
        .execute();
      const latest = new Map<string, Map<string, ShapingSource>>();
      for (const row of rows) {
        const { seq: _seq, addedAt: _at, ...source } = rowToSource(row);
        const per = latest.get(row.shaping_id) ?? new Map<string, ShapingSource>();
        per.set(sourceIdentity(source), source);
        latest.set(row.shaping_id, per);
      }
      for (const [raw, per] of latest) {
        out.set(storedId("shaping", "source row", raw), [...per.values()]);
      }
      return out;
    },
    async putRelated(id, rows) {
      for (const r of rows) {
        await db
          .insertInto("shaping_related_issue")
          .values(relatedToRow(id, r))
          .onConflict((oc) =>
            oc.columns(["shaping_id", "number"]).doUpdateSet({
              title: r.title,
              state: r.state,
              reason: r.reason,
            }),
          )
          .execute();
      }
    },
    async related(id) {
      const rows = await db
        .selectFrom("shaping_related_issue")
        .selectAll()
        .where("shaping_id", "=", id)
        .orderBy("number", "asc")
        .execute();
      return rows.map(rowToRelated);
    },
    async relatedCounts(ids) {
      const out = new Map<ShapingId, number>();
      if (ids.length === 0) return out;
      const rows = await db
        .selectFrom("shaping_related_issue")
        .select(["shaping_id", (eb) => eb.fn.countAll<number>().as("n")])
        .where("shaping_id", "in", ids)
        .groupBy("shaping_id")
        .execute();
      for (const r of rows) out.set(storedId("shaping", "related count", r.shaping_id), r.n);
      return out;
    },
    async addFindings(rows) {
      if (rows.length === 0) return;
      await db.insertInto("shaping_finding").values(rows.map(findingToRow)).execute();
    },
    async findings(id) {
      const rows = await db
        .selectFrom("shaping_finding")
        .selectAll()
        .where("shaping_id", "=", id)
        .orderBy("seq", "asc")
        .execute();
      return rows.map(rowToFinding);
    },
    async findingCounts(ids) {
      const out = new Map<ShapingId, FindingCounts>();
      if (ids.length === 0) return out;
      const rows = await db
        .selectFrom("shaping_finding")
        .select(["shaping_id", "status", (eb) => eb.fn.countAll<number>().as("n")])
        .where("shaping_id", "in", ids)
        .groupBy(["shaping_id", "status"])
        .execute();
      for (const r of rows) {
        const id = storedId("shaping", "finding count", r.shaping_id);
        const prev = out.get(id) ?? { confirmed: 0, refuted: 0, unclear: 0 };
        const n = r.n;
        out.set(id, {
          confirmed: prev.confirmed + (r.status === "confirmed" ? n : 0),
          refuted: prev.refuted + (r.status === "refuted" ? n : 0),
          unclear: prev.unclear + (r.status === "unclear" ? n : 0),
        });
      }
      return out;
    },
    async appendSteps(rows) {
      if (rows.length === 0) return;
      await db.insertInto("shaping_step").values(rows.map(stepToRow)).execute();
    },
    async timeline(id) {
      const rows = await db
        .selectFrom("shaping_step")
        .selectAll()
        .where("shaping_id", "=", id)
        .orderBy("seq", "asc")
        .execute();
      return rows.map(rowToStep);
    },
    async addChangeIssues(projectId, issues) {
      const rows = [...issues].flatMap(([change, numbers]) =>
        numbers.map((issue) => ({ project_id: projectId, change_id: change, issue })),
      );
      if (rows.length === 0) return;
      await db
        .insertInto("shaping_change_issue")
        .values(rows)
        .onConflict((oc) => oc.doNothing())
        .execute();
    },
    async changeIssues(projectId) {
      const rows = await db
        .selectFrom("shaping_change_issue")
        .selectAll()
        .where("project_id", "=", projectId)
        .orderBy("change_id", "asc")
        .orderBy("issue", "asc")
        .execute();
      const out = new Map<ChangeId, number[]>();
      for (const r of rows) {
        const id = storedId("change", "change issue", r.change_id);
        out.set(id, [...(out.get(id) ?? []), r.issue]);
      }
      return out;
    },
    async bumpVersion(projectId) {
      const row = await db
        .insertInto("shaping_board")
        .values({ project_id: projectId, version: 1 })
        .onConflict((oc) =>
          oc
            .column("project_id")
            .doUpdateSet((eb) => ({ version: eb("shaping_board.version", "+", 1) })),
        )
        .returning("version")
        .executeTakeFirstOrThrow();
      return row.version;
    },
    async version(projectId) {
      const row = await db
        .selectFrom("shaping_board")
        .select("version")
        .where("project_id", "=", projectId)
        .executeTakeFirst();
      return row?.version ?? 0;
    },
  };
}
