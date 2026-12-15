import type { UnitRepositoryFactory } from "../server/ports.ts";
import { sqliteUnitRepository } from "./unit-repository.ts";

export { unitsMigrations } from "./migrations.ts";
export type { UnitsTables } from "./schema.ts";

export const sqliteUnitRepositories: UnitRepositoryFactory = (db) => sqliteUnitRepository(db);
