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
import type { InputsRepositories, InputsTables } from "../store/index.ts";

export type InputsDeps = {
  readonly db: Kysely<OutboxTables & InputsTables>;
  readonly repos: InputsRepositories;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type InputsUnit = UnitOfWork<OutboxTables & InputsTables, DomainEvent>;

/**
 * Repositories bound to the unit's transaction. Kysely cannot relate
 * `Transaction<OutboxTables & InputsTables>` to `Kysely<InputsTables>`;
 * the former only adds tables, so the narrowing is safe.
 */
export function reposFor(
  repos: InputsRepositories,
  uow: InputsUnit,
): ReturnType<InputsRepositories> {
  return repos(uow.trx as unknown as Kysely<InputsTables>);
}
