import type { ChangeRepositoryFactory } from "../server/ports.ts";
import { sqliteChangeRepository } from "./change-repository.ts";

export { changesMigrations } from "./migrations.ts";
export type { ChangesDb, ChangesTables } from "./schema.ts";

export const sqliteChangeRepositories: ChangeRepositoryFactory = (db) => sqliteChangeRepository(db);
