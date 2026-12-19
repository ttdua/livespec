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
import type { ProjectsTables } from "../store/schema.ts";
import type { OrchestratorModelGuard, WorkflowPackGuard } from "./guard.ts";
import type { RepositoryFactory } from "./ports.ts";

export type ProjectServiceDeps = {
  readonly db: Kysely<OutboxTables & ProjectsTables>;
  readonly repos: RepositoryFactory;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
  /** Checked before a project switches to a different workflow pack. */
  readonly packGuard?: WorkflowPackGuard;
  /** Checked before a project is added with, or switched to, a different orchestrator model. */
  readonly modelGuard?: OrchestratorModelGuard;
};

export type SettingsUnit = UnitOfWork<OutboxTables & ProjectsTables, DomainEvent>;

/** Repositories bound to the unit's transaction. */
export function reposFor(
  repos: RepositoryFactory,
  uow: SettingsUnit,
): ReturnType<RepositoryFactory> {
  return repos(uow.trx);
}
