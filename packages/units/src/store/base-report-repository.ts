import { storedId } from "@livespec/store";
import type { Kysely } from "kysely";
import type { BaseReport } from "../domain/base-report.ts";
import type { BaseReportRepository } from "../server/ports.ts";
import type { UnitBaseReportTable, UnitsTables } from "./schema.ts";

const STATES = ["starting", "waiting", "done"] as const;

function rowToReport(row: UnitBaseReportTable): BaseReport {
  const state = STATES.find((s) => s === row.state);
  if (state === undefined) throw new Error(`corrupt base report ${row.change_id}: invalid state`);
  return { seq: row.seq, state };
}

export function sqliteBaseReportRepository(db: Kysely<UnitsTables>): BaseReportRepository {
  return {
    async baseReport(changeId) {
      const row = await db
        .selectFrom("unit_base_report")
        .selectAll()
        .where("change_id", "=", changeId)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToReport(row);
    },
    async openBaseReports() {
      const rows = await db
        .selectFrom("unit_base_report")
        .selectAll()
        .where("state", "!=", "done")
        .orderBy("change_id", "asc")
        .execute();
      return rows.map((row) => ({
        changeId: storedId("change", "base report", row.change_id),
        ...rowToReport(row),
      }));
    },
    async saveBaseReport(changeId, { seq, state }) {
      await db
        .insertInto("unit_base_report")
        .values({ change_id: changeId, seq, state })
        .onConflict((oc) => oc.column("change_id").doUpdateSet({ seq, state }))
        .execute();
    },
  };
}
