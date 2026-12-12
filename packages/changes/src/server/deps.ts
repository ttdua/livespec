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
import type { Actor } from "../domain/change.ts";
import type { Facts } from "../domain/decision.ts";
import type { ChangesTables } from "../store/schema.ts";
import type {
  ChangeRepository,
  ChangeRepositoryFactory,
  GateStatus,
  InputSink,
  MainSessions,
  PackFlows,
  PhaseExitCheck,
  ProjectRules,
  SpecDeltas,
  StatusSignalSource,
  StuckRequests,
} from "./ports.ts";

export type ChangesServiceDeps = {
  readonly db: Kysely<OutboxTables & ChangesTables>;
  readonly repos: ChangeRepositoryFactory;
  readonly flows: PackFlows;
  readonly projects: ProjectRules;
  readonly deltas: SpecDeltas;
  readonly gates: GateStatus;
  readonly exitChecks: readonly PhaseExitCheck[];
  readonly signals: readonly StatusSignalSource[];
  readonly sessions: MainSessions;
  readonly inputs: InputSink;
  readonly stuck: StuckRequests;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type ChangeUnit = UnitOfWork<OutboxTables & ChangesTables, DomainEvent>;

/**
 * Kysely cannot relate `Kysely<OutboxTables & ChangesTables>` (or its transaction) to
 * `Kysely<ChangesTables>`; the former only adds tables, so the narrowing is safe.
 */
const narrow = (db: unknown) => db as Kysely<ChangesTables>;

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: ChangesServiceDeps): ChangeRepository => deps.repos(narrow(deps.db));

/** Repository bound to the unit's transaction. */
export const unitRepo = (deps: ChangesServiceDeps, uow: ChangeUnit): ChangeRepository =>
  deps.repos(narrow(uow.trx));

export const factsOf = (deps: ChangesServiceDeps, actor: Actor): Facts => ({
  now: deps.clock.now(),
  eventId: () => deps.ids.next("event"),
  actor,
});
