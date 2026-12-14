import type { ShapingRepositoryFactory } from "../server/ports.ts";
import { sqliteShapingRepository } from "./shaping-repository.ts";

export { shapingsMigrations } from "./migrations.ts";
export type { ShapingsDb, ShapingsTables } from "./schema.ts";

export const sqliteShapingRepositories: ShapingRepositoryFactory = (db) =>
  sqliteShapingRepository(db);
