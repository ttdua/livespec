import { storedId } from "@livespec/store";
import type { Kysely } from "kysely";
import type { UnitRepository } from "../server/ports.ts";
import { sqliteBaseReportRepository } from "./base-report-repository.ts";
import {
  amendmentToRow,
  planToRow,
  receiptToRow,
  rowToAmendment,
  rowToPlan,
  rowToReceipt,
  rowToUnit,
  unitToRow,
} from "./rows.ts";
import type { UnitsTables } from "./schema.ts";

export function sqliteUnitRepository(db: Kysely<UnitsTables>): UnitRepository {
  const unitRow = async (column: "id" | "stuck_request_id", value: string) => {
    const row = await db
      .selectFrom("unit")
      .selectAll()
      .where(column, "=", value)
      .executeTakeFirst();
    return row === undefined ? undefined : rowToUnit(row);
  };

  return {
    ...sqliteBaseReportRepository(db),
    async plan(changeId) {
      const row = await db
        .selectFrom("unit_plan")
        .selectAll()
        .where("change_id", "=", changeId)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToPlan(row);
    },
    unitById: (id) => unitRow("id", id),
    unitByStuck: (requestId) => unitRow("stuck_request_id", requestId),
    async units(changeId) {
      const rows = await db
        .selectFrom("unit")
        .selectAll()
        .where("change_id", "=", changeId)
        .orderBy("position", "asc")
        .orderBy("name", "asc")
        .execute();
      return rows.map(rowToUnit);
    },
    async receipts(changeId) {
      const rows = await db
        .selectFrom("unit_receipt")
        .selectAll()
        .where("change_id", "=", changeId)
        .orderBy("unit_id", "asc")
        .orderBy("seq", "asc")
        .execute();
      return rows.map(rowToReceipt);
    },
    async amendments(changeId) {
      const rows = await db
        .selectFrom("unit_amendment")
        .selectAll()
        .where("change_id", "=", changeId)
        .orderBy("id", "asc")
        .execute();
      return rows.map(rowToAmendment);
    },
    async amendmentByRequest(requestId) {
      const row = await db
        .selectFrom("unit_amendment")
        .selectAll()
        .where("request_id", "=", requestId)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToAmendment(row);
    },
    async awaitedRequests() {
      const stuck = await db
        .selectFrom("unit")
        .select(["change_id", "stuck_request_id as request_id"])
        .where("stuck_request_id", "is not", null)
        .where("dropped", "=", 0)
        .orderBy("id", "asc")
        .execute();
      const pending = await db
        .selectFrom("unit_amendment")
        .select(["change_id", "request_id"])
        .where("state", "=", "pending")
        .orderBy("id", "asc")
        .execute();
      return [...stuck, ...pending].flatMap(({ change_id, request_id }) =>
        request_id === null
          ? []
          : [
              {
                changeId: storedId("change", "awaited request", change_id),
                requestId: storedId("request", "awaited request", request_id),
              },
            ],
      );
    },
    async savePlan(plan, expectedVersion) {
      const row = planToRow(plan);
      if (expectedVersion === 0) {
        const inserted = await db
          .insertInto("unit_plan")
          .values(row)
          .onConflict((oc) => oc.column("change_id").doNothing())
          .executeTakeFirst();
        return inserted.numInsertedOrUpdatedRows !== 0n;
      }
      const { change_id: _id, ...set } = row;
      const updated = await db
        .updateTable("unit_plan")
        .set(set)
        .where("change_id", "=", plan.changeId)
        .where("version", "=", expectedVersion)
        .executeTakeFirst();
      return updated.numUpdatedRows !== 0n;
    },
    async putUnits(units) {
      for (const unit of units) {
        const row = unitToRow(unit);
        const { id: _id, ...set } = row;
        await db
          .insertInto("unit")
          .values(row)
          .onConflict((oc) => oc.column("id").doUpdateSet(set))
          .execute();
      }
    },
    async appendReceipt(receipt) {
      const unit = await db
        .selectFrom("unit")
        .select("change_id")
        .where("id", "=", receipt.unitId)
        .executeTakeFirstOrThrow();
      await db.insertInto("unit_receipt").values(receiptToRow(receipt, unit.change_id)).execute();
    },
    async putAmendment(amendment) {
      const row = amendmentToRow(amendment);
      const { id: _id, ...set } = row;
      await db
        .insertInto("unit_amendment")
        .values(row)
        .onConflict((oc) => oc.column("id").doUpdateSet(set))
        .execute();
    },
  };
}
