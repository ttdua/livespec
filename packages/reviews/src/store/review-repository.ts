import type { ReviewId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import { sql, type Kysely } from "kysely";
import type { ReviewRepository } from "../server/ports.ts";
import { findingToRow, roundToRow, rowToFinding, rowToRound } from "./rows.ts";
import type { ReviewsTables } from "./schema.ts";

/** Fixed query count per method: lists never read per row. */
export function sqliteReviewRepository(db: Kysely<ReviewsTables>): ReviewRepository {
  const base = () => db.selectFrom("review_finding").selectAll();
  const findingsWhere = async (build: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => {
    const rows = await build(base())
      .orderBy(sql`rowid`)
      .execute();
    return rows.map(rowToFinding);
  };

  return {
    async getRound(id) {
      const row = await db
        .selectFrom("review_round")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToRound(row);
    },
    async roundsOfChange(changeId) {
      const rows = await db
        .selectFrom("review_round")
        .selectAll()
        .where("change_id", "=", changeId)
        .orderBy("opened_at", "asc")
        .orderBy("number", "asc")
        .orderBy("id", "asc")
        .execute();
      return rows.map(rowToRound);
    },
    async roundsOfSubject(key) {
      let q = db
        .selectFrom("review_round")
        .selectAll()
        .where("change_id", "=", key.changeId)
        .where("phase_id", "=", key.phaseId);
      q =
        key.unitId === undefined
          ? q.where("subject_unit_id", "is", null)
          : q.where("subject_unit_id", "=", key.unitId);
      q =
        key.persona === undefined
          ? q.where("persona", "is", null)
          : q.where("persona", "=", key.persona);
      const rows = await q.orderBy("number", "asc").execute();
      return rows.map(rowToRound);
    },
    async getFinding(id) {
      const row = await db
        .selectFrom("review_finding")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToFinding(row);
    },
    findingsOfChange: (changeId) => findingsWhere((q) => q.where("change_id", "=", changeId)),
    async findingsOfRounds(ids) {
      if (ids.length === 0) return [];
      return findingsWhere((q) => q.where("round_id", "in", ids));
    },
    handedOff: (projectId) =>
      findingsWhere((q) =>
        q
          .where("project_id", "=", projectId)
          .where("disposition_kind", "in", ["moved-to-change", "new-change", "needs-shaping"]),
      ),
    incoming: (changeId) =>
      findingsWhere((q) =>
        q
          .where("target_id", "=", changeId)
          .where("disposition_kind", "in", ["moved-to-change", "new-change"]),
      ),
    async withPendingDecision() {
      // The LIKE only narrows the scan; the state is rechecked on the parsed decisions.
      const rows = await findingsWhere((q) =>
        q.where("decisions", "like", '%"state":"pending"%').where("disposition", "is", null),
      );
      return rows.filter((f) => f.decisions.some((d) => d.state === "pending"));
    },
    async findingByDecisionRequest(requestId) {
      const rows = await findingsWhere((q) =>
        q.where("decisions", "like", `%"requestId":"${requestId}"%`),
      );
      return rows.find((f) => f.decisions.some((d) => d.requestId === requestId));
    },
    async budget(subjectKey) {
      const row = await db
        .selectFrom("review_budget")
        .selectAll()
        .where("subject_key", "=", subjectKey)
        .executeTakeFirst();
      if (row === undefined) return undefined;
      return {
        budgetFrom: row.budget_from,
        attempt: row.attempt,
        ...(row.stuck_request_id === null
          ? {}
          : {
              stuckRequestId: storedId(
                "request",
                `review budget ${subjectKey}`,
                row.stuck_request_id,
              ),
            }),
      };
    },
    async saveBudget(subjectKey, budget) {
      const set = {
        budget_from: budget.budgetFrom,
        attempt: budget.attempt,
        stuck_request_id: budget.stuckRequestId ?? null,
      };
      await db
        .insertInto("review_budget")
        .values({ subject_key: subjectKey, ...set })
        .onConflict((oc) => oc.column("subject_key").doUpdateSet(set))
        .execute();
    },
    async insertRound(round) {
      await db.insertInto("review_round").values(roundToRow(round)).execute();
    },
    async updateRound(round) {
      const { id: _id, ...set } = roundToRow(round);
      await db.updateTable("review_round").set(set).where("id", "=", round.id).execute();
    },
    async insertFindings(findings) {
      if (findings.length === 0) return;
      const ids: ReviewId[] = [...new Set(findings.map((f) => f.roundId))];
      const rounds = await db
        .selectFrom("review_round")
        .select(["id", "project_id"])
        .where("id", "in", ids)
        .execute();
      const projectOf = new Map(rounds.map((r) => [r.id, r.project_id]));
      const rows = findings.map((f) => {
        const projectId = projectOf.get(f.roundId);
        if (projectId === undefined) throw new Error(`review round ${f.roundId} is not stored`);
        return findingToRow(f, projectId);
      });
      await db.insertInto("review_finding").values(rows).execute();
    },
    async updateFinding(finding) {
      const { id: _id, project_id: _p, ...set } = findingToRow(finding, "");
      await db.updateTable("review_finding").set(set).where("id", "=", finding.id).execute();
    },
    async bumpVersion(changeId) {
      const row = await db
        .insertInto("review_version")
        .values({ change_id: changeId, version: 1 })
        .onConflict((oc) =>
          oc
            .column("change_id")
            .doUpdateSet((eb) => ({ version: eb("review_version.version", "+", 1) })),
        )
        .returning("version")
        .executeTakeFirstOrThrow();
      return row.version;
    },
    async version(changeId) {
      const row = await db
        .selectFrom("review_version")
        .select("version")
        .where("change_id", "=", changeId)
        .executeTakeFirst();
      return row?.version ?? 0;
    },
  };
}
