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
import type { Facts } from "../domain/decision.ts";
import type { RequestsTables } from "../store/schema.ts";
import type {
  AnswerDrafts,
  EvidenceResolver,
  MainSessionOf,
  RequestInputs,
  RequestRepository,
  RequestRepositoryFactory,
  ReviewFindings,
} from "./ports.ts";

export type RequestsServiceDeps = {
  readonly db: Kysely<OutboxTables & RequestsTables>;
  readonly repos: RequestRepositoryFactory;
  readonly evidence: EvidenceResolver;
  readonly findings: ReviewFindings;
  readonly inputs: RequestInputs;
  readonly mainSessions: MainSessionOf;
  readonly drafts: AnswerDrafts;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

/** What opening a request inside a caller's unit needs. */
export type InUnitDeps = Pick<RequestsServiceDeps, "repos" | "clock" | "ids" | "tracer">;

export type RequestUnit = UnitOfWork<OutboxTables & RequestsTables, DomainEvent>;

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: RequestsServiceDeps): RequestRepository => deps.repos(deps.db);

/** Repository bound to the unit's transaction. */
export function unitRepo(
  deps: Pick<RequestsServiceDeps, "repos">,
  uow: RequestUnit,
): RequestRepository {
  // Widened to the store type first: a `Transaction` does not narrow to fewer tables directly.
  const trx: Kysely<OutboxTables & RequestsTables> = uow.trx;
  return deps.repos(trx);
}

export const factsOf = (deps: Pick<RequestsServiceDeps, "clock" | "ids">): Facts => ({
  now: deps.clock.now(),
  eventId: () => deps.ids.next("event"),
});
