import type {
  Clock,
  DomainEvent,
  EventBus,
  IdGenerator,
  Logger,
  Tracer,
} from "@livespec/contracts";
import type { UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { InputsDb, InputsRepositories } from "../store/index.ts";

export type InputsDeps = {
  readonly db: Kysely<InputsDb>;
  readonly repos: InputsRepositories;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type InputsUnit = UnitOfWork<InputsDb, DomainEvent>;

/** Repositories bound to the unit's transaction. */
export function reposFor(
  repos: InputsRepositories,
  uow: InputsUnit,
): ReturnType<InputsRepositories> {
  return repos(uow.trx);
}
