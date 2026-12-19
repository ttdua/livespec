import type {
  Clock,
  DomainEvent,
  EventBus,
  IdGenerator,
  Logger,
  Tracer,
} from "@livespec/contracts";
import type { OutboxTables, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import { sqliteSurveyRepository } from "../store/survey-repository.ts";
import type { ScoutsTables } from "../store/schema.ts";
import type { ParentSessions, ResultInputs, ScoutTaskSessions, SurveyRepository } from "./ports.ts";

export type ScoutsDb = OutboxTables & ScoutsTables;

export type ScoutsServiceDeps = {
  readonly db: Kysely<ScoutsDb>;
  readonly sessions: ScoutTaskSessions;
  readonly parents: ParentSessions;
  readonly inputs: ResultInputs;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type ScoutsUnit = UnitOfWork<ScoutsDb, DomainEvent>;

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: ScoutsServiceDeps): SurveyRepository =>
  sqliteSurveyRepository(deps.db);

/** Repository bound to the unit's transaction. */
export function unitRepo(uow: ScoutsUnit): SurveyRepository {
  // Widened to the store type first: a `Transaction` does not narrow to fewer tables directly.
  const trx: Kysely<ScoutsDb> = uow.trx;
  return sqliteSurveyRepository(trx);
}
