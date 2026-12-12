import type { Kysely } from "kysely";
import { sqliteInputRepository, type InputRepository } from "./input-repository.ts";
import { sqliteRoutingRepository, type RoutingRepository } from "./routing-repository.ts";
import type { InputsDb } from "./schema.ts";

export { inputsMigrations } from "./migrations.ts";
export type { InputsDb, InputsTables } from "./schema.ts";
export type { InputRepository, NewInputRecord } from "./input-repository.ts";
export type { RoutingRepository } from "./routing-repository.ts";

export type InputsRepositories = (db: Kysely<InputsDb>) => {
  inputs: InputRepository;
  routing: RoutingRepository;
};

export const sqliteInputsRepositories: InputsRepositories = (db) => ({
  inputs: sqliteInputRepository(db),
  routing: sqliteRoutingRepository(db),
});
