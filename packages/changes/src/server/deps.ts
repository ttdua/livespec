import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { Actor } from "../domain/change.ts";
import type { Facts } from "../domain/decision.ts";
import type { ChangesTables } from "../store/schema.ts";
import type {
  ChangeRepository,
  ChangeRepositoryFactory,
  ChangeUnit,
  ChangeUnits,
  GateStatus,
  IncomingFindings,
  InputSink,
  MainSessions,
  PackFlows,
  PhaseEntries,
  PhaseExitCheck,
  PlanRevisions,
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
  readonly plans: PlanRevisions;
  readonly exitChecks: readonly PhaseExitCheck[];
  readonly signals: readonly StatusSignalSource[];
  readonly sessions: MainSessions;
  readonly inputs: InputSink;
  readonly incoming: IncomingFindings;
  readonly phaseEntries: PhaseEntries;
  readonly units: ChangeUnits;
  readonly stuck: StuckRequests;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type { ChangeUnit };

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: ChangesServiceDeps): ChangeRepository => deps.repos(deps.db);

/** Repository bound to the unit's transaction. */
export const unitRepo = (deps: ChangesServiceDeps, uow: ChangeUnit): ChangeRepository =>
  deps.repos(uow.trx);

export const factsOf = (deps: ChangesServiceDeps, actor: Actor): Facts => ({
  now: deps.clock.now(),
  eventId: () => deps.ids.next("event"),
  actor,
});
