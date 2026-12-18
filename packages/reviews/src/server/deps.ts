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
import type { ReviewsTables } from "../store/schema.ts";
import type {
  ChangeFacts,
  ChangeHeads,
  FindingDecisions,
  FixEvidence,
  FollowUpWork,
  HandoffInputs,
  ReviewLimits,
  ReviewRepository,
  ReviewRepositoryFactory,
  ReviewRequests,
  ShapingFacts,
  UnitFiles,
} from "./ports.ts";

export type ReviewsDb = OutboxTables & ReviewsTables;

export type ReviewsServiceDeps = {
  readonly db: Kysely<ReviewsDb>;
  readonly repos: ReviewRepositoryFactory;
  readonly changes: ChangeFacts;
  readonly heads: ChangeHeads;
  readonly unitFiles: UnitFiles;
  readonly fixEvidence: FixEvidence;
  readonly limits: ReviewLimits;
  readonly reviewRequests: ReviewRequests;
  readonly decisions: FindingDecisions;
  readonly followUp: FollowUpWork;
  readonly shapings: ShapingFacts;
  readonly handoff: HandoffInputs;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type ReviewsUnit = UnitOfWork<ReviewsDb, DomainEvent>;

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: ReviewsServiceDeps): ReviewRepository => deps.repos(deps.db);

/** Repository bound to the unit's transaction. */
export function unitRepo(deps: ReviewsServiceDeps, uow: ReviewsUnit): ReviewRepository {
  // Widened to the store type first: a `Transaction` does not narrow to fewer tables directly.
  const trx: Kysely<ReviewsDb> = uow.trx;
  return deps.repos(trx);
}
