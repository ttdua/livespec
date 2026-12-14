import type { RequestRepositoryFactory } from "../server/ports.ts";
import { sqliteRequestRepository } from "./request-repository.ts";

export { requestsMigrations } from "./migrations.ts";
export type { RequestsTables } from "./schema.ts";

export const sqliteRequestRepositories: RequestRepositoryFactory = (db) =>
  sqliteRequestRepository(db);
