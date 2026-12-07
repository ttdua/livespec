import type { RepositoryFactory } from "../server/ports.ts";
import { sqliteAppSettingsRepository } from "./app-settings-repository.ts";
import { sqliteProjectRepository } from "./project-repository.ts";

export { projectsMigrations } from "./migrations.ts";
export type { ProjectsTables } from "./schema.ts";

export const sqliteRepositories: RepositoryFactory = (db) => ({
  projects: sqliteProjectRepository(db),
  appSettings: sqliteAppSettingsRepository(db),
});
