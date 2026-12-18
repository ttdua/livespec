import { sql, type Kysely } from "kysely";
import type { ScoutFinding, Survey } from "../domain/survey.ts";
import type { SurveyRepository } from "../server/ports.ts";
import {
  findingToRow,
  rowToFinding,
  rowToSurvey,
  stateToColumns,
  subjectToColumns,
  surveyToRow,
} from "./rows.ts";
import type { ScoutSurveyTable, ScoutsTables } from "./schema.ts";

/** Fixed query count per method: the findings of many surveys are read in one query. */
export function sqliteSurveyRepository(db: Kysely<ScoutsTables>): SurveyRepository {
  async function hydrate(rows: readonly ScoutSurveyTable[]): Promise<readonly Survey[]> {
    if (rows.length === 0) return [];
    const found = await db
      .selectFrom("scout_finding")
      .selectAll()
      .where(
        "survey_id",
        "in",
        rows.map((r) => r.id),
      )
      .orderBy("survey_id")
      .orderBy("seq")
      .execute();
    const bySurvey = new Map<string, ScoutFinding[]>();
    for (const f of found) {
      const list = bySurvey.get(f.survey_id) ?? [];
      list.push(rowToFinding(f));
      bySurvey.set(f.survey_id, list);
    }
    return rows.map((r) => rowToSurvey(r, bySurvey.get(r.id) ?? []));
  }
  const one = async (rows: Promise<ScoutSurveyTable[]>) => (await hydrate(await rows))[0];
  const surveys = () => db.selectFrom("scout_survey").selectAll();

  return {
    async insertIfAbsent(survey) {
      const result = await db
        .insertInto("scout_survey")
        .values(surveyToRow(survey))
        .onConflict((oc) => oc.doNothing())
        .executeTakeFirst();
      return (result.numInsertedOrUpdatedRows ?? 0n) > 0n;
    },
    byTask: (taskId) => one(surveys().where("task_id", "=", taskId).execute()),
    byId: (id) => one(surveys().where("id", "=", id).execute()),
    async listBySubject(subject) {
      const cols = subjectToColumns(subject);
      return hydrate(
        await surveys()
          .where("subject_kind", "=", cols.subject_kind)
          .where("subject_id", "=", cols.subject_id)
          .orderBy("opened_at")
          .orderBy(sql`rowid`)
          .execute(),
      );
    },
    async listOpen() {
      return hydrate(
        await surveys()
          .where("state", "=", "open")
          .orderBy("opened_at")
          .orderBy(sql`rowid`)
          .execute(),
      );
    },
    async appendFindings(surveyId, findings) {
      if (findings.length === 0) return;
      await db
        .insertInto("scout_finding")
        .values(findings.map((f) => findingToRow(surveyId, f)))
        .execute();
    },
    async saveState(survey) {
      await db
        .updateTable("scout_survey")
        .set({ ...stateToColumns(survey.state), version: survey.version })
        .where("id", "=", survey.id)
        .execute();
    },
  };
}
