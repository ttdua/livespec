import type { Kysely } from "kysely";
import type { SurveyRepository } from "../server/ports.ts";
import type { ScoutsTables } from "./schema.ts";
import { sqliteSurveyRepository as create } from "./survey-repository.ts";

export { scoutsMigrations } from "./migrations.ts";
export type { ScoutsTables } from "./schema.ts";

export const sqliteSurveyRepository: (db: Kysely<ScoutsTables>) => SurveyRepository = create;
