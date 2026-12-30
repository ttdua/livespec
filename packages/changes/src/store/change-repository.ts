import type { ChangeId, ProjectId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import { sql, type Kysely } from "kysely";
import type { ChangeRepository, ClosedChange } from "../server/ports.ts";
import {
  changeToRow,
  documentToRow,
  parseState,
  rowToChange,
  rowToDocument,
  rowToStep,
  stepToRow,
} from "./rows.ts";
import type { ChangesDb, ChangeTable } from "./schema.ts";

/** A change whose stage is not `closed`; `state` is the change's JSON column. */
const openChange = sql<boolean>`json_extract(change.state, '$.stage') <> 'closed'`;

export function sqliteChangeRepository(db: Kysely<ChangesDb>): ChangeRepository {
  async function hydrate(rows: readonly ChangeTable[]) {
    if (rows.length === 0) return [];
    const deps = await db
      .selectFrom("change_dependency")
      .select(["change_id", "depends_on"])
      .where(
        "change_id",
        "in",
        rows.map((r) => r.id),
      )
      .orderBy(sql`rowid`)
      .execute();
    const byChange = new Map<string, string[]>();
    for (const d of deps)
      byChange.set(d.change_id, [...(byChange.get(d.change_id) ?? []), d.depends_on]);
    return rows.map((r) => rowToChange(r, byChange.get(r.id) ?? []));
  }

  async function writeDependencies(id: string, dependsOn: readonly string[]) {
    await db.deleteFrom("change_dependency").where("change_id", "=", id).execute();
    if (dependsOn.length === 0) return;
    await db
      .insertInto("change_dependency")
      .values(dependsOn.map((depends_on) => ({ change_id: id, depends_on })))
      .execute();
  }

  return {
    async get(id) {
      const row = await db.selectFrom("change").selectAll().where("id", "=", id).executeTakeFirst();
      return row === undefined ? undefined : (await hydrate([row]))[0];
    },
    async byProject(projectId: ProjectId) {
      const rows = await db
        .selectFrom("change")
        .selectAll()
        .where("project_id", "=", projectId)
        .orderBy("created_at", "asc")
        .orderBy("id", "asc")
        .execute();
      return hydrate(rows);
    },
    async openByProject(projectId: ProjectId) {
      const rows = await db
        .selectFrom("change")
        .selectAll()
        .where("project_id", "=", projectId)
        .where(openChange)
        .orderBy("created_at", "asc")
        .orderBy("id", "asc")
        .execute();
      return hydrate(rows);
    },
    async started() {
      const rows = await db
        .selectFrom("change")
        .selectAll()
        .where(sql<boolean>`json_extract(change.state, '$.stage') = 'started'`)
        .orderBy("created_at", "asc")
        .orderBy("id", "asc")
        .execute();
      return hydrate(rows);
    },
    async closedSince(projectId: ProjectId, since: Date) {
      const rows = await db
        .selectFrom("change")
        .select(["id", "name", "state"])
        .where("project_id", "=", projectId)
        .where(sql<boolean>`json_extract(change.state, '$.closedAt') >= ${since.getTime()}`)
        .orderBy(sql`json_extract(change.state, '$.closedAt')`, "desc")
        .orderBy("id", "asc")
        .execute();
      return rows.map((r): ClosedChange => {
        const state = parseState(r.id, r.state);
        if (state.stage !== "closed") throw new Error(`change ${r.id} is not closed`);
        return {
          id: storedId("change", `project ${projectId}`, r.id),
          name: r.name,
          outcome: state.outcome.kind,
          closedAt: state.closedAt,
        };
      });
    },
    async byIds(ids: readonly ChangeId[]) {
      if (ids.length === 0) return [];
      const rows = await db.selectFrom("change").selectAll().where("id", "in", ids).execute();
      const found = new Map((await hydrate(rows)).map((c) => [c.id, c]));
      return ids.flatMap((id) => found.get(id) ?? []);
    },
    async byKey(projectId, key) {
      const row = await db
        .selectFrom("change")
        .selectAll()
        .where("project_id", "=", projectId)
        .where("idempotency_key", "=", key)
        .executeTakeFirst();
      return row === undefined ? undefined : (await hydrate([row]))[0];
    },
    async names(projectId) {
      const rows = await db
        .selectFrom("change")
        .select("name")
        .where("project_id", "=", projectId)
        .execute();
      return new Set(rows.map((r) => r.name));
    },
    async insert(change, key) {
      await db.insertInto("change").values(changeToRow(change, key)).execute();
      await writeDependencies(change.id, change.dependsOn);
    },
    async save(change, expectedVersion) {
      const { id: _id, idempotency_key: _key, ...set } = changeToRow(change, undefined);
      const updated = await db
        .updateTable("change")
        .set(set)
        .where("id", "=", change.id)
        .where("version", "=", expectedVersion)
        .executeTakeFirst();
      if (updated.numUpdatedRows === 0n) return false;
      await writeDependencies(change.id, change.dependsOn);
      return true;
    },
    async lastStepAt(projectId, opts) {
      const rows = await db
        .selectFrom("change_step")
        .innerJoin("change", "change.id", "change_step.change_id")
        .select(["change_step.change_id", (eb) => eb.fn.max("change_step.at").as("last_at")])
        .where("change.project_id", "=", projectId)
        .$if(opts?.openOnly === true, (qb) => qb.where(openChange))
        .groupBy("change_step.change_id")
        .execute();
      return new Map(
        rows.map((r) => [
          storedId("change", `project ${projectId}`, r.change_id),
          new Date(r.last_at),
        ]),
      );
    },
    async appendSteps(steps) {
      if (steps.length === 0) return;
      await db.insertInto("change_step").values(steps.map(stepToRow)).execute();
    },
    async timeline(changeId) {
      const rows = await db
        .selectFrom("change_step")
        .selectAll()
        .where("change_id", "=", changeId)
        .orderBy("seq", "asc")
        .execute();
      return rows.map(rowToStep);
    },
    async stepsOfKind(projectId, kind, opts) {
      const rows = await db
        .selectFrom("change_step")
        .innerJoin("change", "change.id", "change_step.change_id")
        .selectAll("change_step")
        .where("change.project_id", "=", projectId)
        .$if(opts?.openOnly === true, (qb) => qb.where(openChange))
        .where("change_step.kind", "=", kind)
        .orderBy("change_step.at", "asc")
        .orderBy("change_step.change_id", "asc")
        .orderBy("change_step.seq", "asc")
        .execute();
      return rows.map(rowToStep);
    },
    async bumpBoard(projectId) {
      const row = await db
        .insertInto("change_board")
        .values({ project_id: projectId, version: 1 })
        .onConflict((oc) =>
          oc
            .column("project_id")
            .doUpdateSet((eb) => ({ version: eb("change_board.version", "+", 1) })),
        )
        .returning("version")
        .executeTakeFirstOrThrow();
      return row.version;
    },
    async document(id) {
      const row = await db
        .selectFrom("change_document")
        .selectAll()
        .where("change_id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToDocument(row);
    },
    async saveDocument(document) {
      const row = documentToRow(document);
      const { change_id: _id, ...set } = row;
      await db
        .insertInto("change_document")
        .values(row)
        .onConflict((oc) => oc.column("change_id").doUpdateSet(set))
        .execute();
    },
    async board(projectId) {
      const row = await db
        .selectFrom("change_board")
        .select("version")
        .where("project_id", "=", projectId)
        .executeTakeFirst();
      return row?.version ?? 0;
    },
  };
}
