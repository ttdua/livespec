import type { Kysely } from "kysely";
import type { ShipmentRepository } from "../server/ports.ts";
import { rowToShipment, shipmentToRow } from "./rows.ts";
import type { ShippingTables } from "./schema.ts";

export function sqliteShipmentRepository(db: Kysely<ShippingTables>): ShipmentRepository {
  const inOrder = () => db.selectFrom("shipment").selectAll().orderBy("change_id");
  return {
    async get(id) {
      const row = await db
        .selectFrom("shipment")
        .selectAll()
        .where("change_id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : rowToShipment(row);
    },
    async byProject(projectId) {
      const rows = await inOrder().where("project_id", "=", projectId).execute();
      return rows.map(rowToShipment);
    },
    async inStages(stages) {
      if (stages.length === 0) return [];
      const rows = await inOrder().where("stage", "in", stages).execute();
      return rows.map(rowToShipment);
    },
    async insert(shipment) {
      await db.insertInto("shipment").values(shipmentToRow(shipment)).execute();
    },
    async save(shipment, expectedVersion) {
      const { change_id, ...set } = shipmentToRow(shipment);
      const updated = await db
        .updateTable("shipment")
        .set(set)
        .where("change_id", "=", change_id)
        .where("version", "=", expectedVersion)
        .executeTakeFirst();
      return updated.numUpdatedRows !== 0n;
    },
  };
}
