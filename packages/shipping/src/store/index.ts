import type { ShipmentRepositoryFactory } from "../server/ports.ts";
import { sqliteShipmentRepository } from "./shipment-repository.ts";

export { shippingMigrations } from "./migrations.ts";
export type { ShipmentTable, ShippingTables } from "./schema.ts";

export const sqliteShipmentRepositories: ShipmentRepositoryFactory = (db) =>
  sqliteShipmentRepository(db);
