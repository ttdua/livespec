import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { UnitContract } from "../domain/unit.ts";
import type { UnitsTables } from "../store/schema.ts";
import type {
  BaseRunReports,
  BuildModeAdvisor,
  ChangeFacts,
  ChangeSpec,
  PlanGates,
  PlanLimits,
  RequestAnswers,
  UnitRepository,
  UnitRepositoryFactory,
  UnitRequests,
  UnitReviews,
  UnitsUnit,
  UnitWorkspace,
  VerifyRuns,
} from "./ports.ts";

export type UnitsDb = OutboxTables & UnitsTables;

export type UnitsServiceDeps = {
  readonly db: Kysely<UnitsDb>;
  readonly repos: UnitRepositoryFactory;
  readonly changes: ChangeFacts;
  readonly spec: ChangeSpec;
  readonly limits: PlanLimits;
  readonly gates: PlanGates;
  readonly workspace: UnitWorkspace;
  readonly verify: VerifyRuns;
  readonly advisor: BuildModeAdvisor;
  readonly requests: UnitRequests;
  readonly reviews: UnitReviews;
  readonly answers: RequestAnswers;
  readonly reports: BaseRunReports;
  readonly digest: (contract: UnitContract) => string;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type { UnitsUnit };

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: UnitsServiceDeps): UnitRepository => deps.repos(deps.db);

/** Repository bound to the unit's transaction. */
export function unitRepo(deps: Pick<UnitsServiceDeps, "repos">, uow: UnitsUnit): UnitRepository {
  // Widened to the store type first: a `Transaction` does not narrow to fewer tables directly.
  const trx: Kysely<UnitsDb> = uow.trx;
  return deps.repos(trx);
}
