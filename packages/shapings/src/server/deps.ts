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
import type { Actor } from "../domain/shaping.ts";
import type { Facts } from "../domain/decision.ts";
import type { ShapingsDb } from "../store/schema.ts";
import type {
  ChangeCreator,
  PackPins,
  ShapingLimit,
  ShapingRepository,
  ShapingRepositoryFactory,
  ShapingReviews,
  ShapingSignals,
  ShapingUnit,
} from "./ports.ts";

/**
 * `dbOf` and `unitOf` narrow the app's database to the Shapings tables (the composition
 * root writes `(x) => x` for both): the generic body touches Shapings tables only through them.
 */
export type ShapingsServiceDeps<DB extends ShapingsDb> = Readonly<{
  db: Kysely<DB>;
  dbOf: (db: Kysely<DB>) => Kysely<ShapingsDb>;
  repos: ShapingRepositoryFactory;
  pins: PackPins;
  limit: ShapingLimit;
  unitOf: (unit: UnitOfWork<DB, DomainEvent>) => ShapingUnit;
  reviews: ShapingReviews<UnitOfWork<DB, DomainEvent>>;
  signals: ShapingSignals;
  changes: ChangeCreator<UnitOfWork<DB, DomainEvent>>;
  clock: Clock;
  ids: IdGenerator;
  bus: EventBus;
  logger: Logger;
  tracer: Tracer;
}>;

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = <DB extends ShapingsDb>(deps: ShapingsServiceDeps<DB>): ShapingRepository =>
  deps.repos(deps.dbOf(deps.db));

/** Repository bound to the unit's transaction. */
export const unitRepo = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  uow: UnitOfWork<DB, DomainEvent>,
): ShapingRepository => deps.repos(deps.unitOf(uow).trx);

export const factsOf = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  actor: Actor,
): Facts => ({
  now: deps.clock.now(),
  eventId: () => deps.ids.next("event"),
  actor,
});
