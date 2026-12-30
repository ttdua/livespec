import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { Facts } from "../domain/decision.ts";
import type { RequestsTables } from "../store/schema.ts";
import type {
  AnswerDrafts,
  AskerSessions,
  DefineGateConditions,
  EvidenceResolver,
  MainSessionOf,
  RequestInputs,
  RequestRepository,
  RequestRepositoryFactory,
  RequestUnit,
  ReviewedShapings,
  ReviewFindings,
} from "./ports.ts";

export type { RequestUnit } from "./ports.ts";

export type RequestsServiceDeps = {
  readonly db: Kysely<OutboxTables & RequestsTables>;
  readonly repos: RequestRepositoryFactory;
  readonly evidence: EvidenceResolver;
  readonly findings: ReviewFindings;
  readonly conditions: DefineGateConditions;
  readonly inputs: RequestInputs;
  readonly askers: AskerSessions;
  readonly mainSessions: MainSessionOf;
  readonly drafts: AnswerDrafts;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

/** What the user's answers need; only they decide a Shaping. */
export type UserAnswersDeps = RequestsServiceDeps & { readonly reviewedShapings: ReviewedShapings };

/** What opening a request inside a caller's unit needs. */
export type InUnitDeps = Pick<RequestsServiceDeps, "repos" | "clock" | "ids" | "tracer">;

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
