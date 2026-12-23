import type { Kysely } from "kysely";
import type { IssueLabel, IssueLabelStore } from "../server/ports.ts";
import type { OrchestratorDb } from "./schema.ts";

export function sqliteIssueLabelStore(db: Kysely<OrchestratorDb>): IssueLabelStore {
  const row = ({ projectId, issue, label }: IssueLabel) => ({
    project_id: projectId,
    issue,
    label,
  });
  return {
    async has(k) {
      const found = await db
        .selectFrom("orchestrator_issue_labels")
        .select("issue")
        .where((eb) => eb.and(row(k)))
        .executeTakeFirst();
      return found !== undefined;
    },
    async add(k) {
      await db
        .insertInto("orchestrator_issue_labels")
        .values(row(k))
        .onConflict((oc) => oc.doNothing())
        .execute();
    },
    async remove(k) {
      await db
        .deleteFrom("orchestrator_issue_labels")
        .where((eb) => eb.and(row(k)))
        .execute();
    },
  };
}
