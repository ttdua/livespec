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
import type { WorkflowPackGuard } from "./guard.ts";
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
};

export type SettingsUnit = UnitOfWork<OutboxTables & ProjectsTables, DomainEvent>;

/**
 * Repositories bound to the unit's transaction. Kysely cannot relate
 * `Transaction<OutboxTables & ProjectsTables>` to `Kysely<ProjectsTables>`;
 * the former only adds tables, so the narrowing is safe.
 */
export function reposFor(
  repos: RepositoryFactory,
  uow: SettingsUnit,
): ReturnType<RepositoryFactory> {
  return repos(uow.trx as unknown as Kysely<ProjectsTables>);
}
