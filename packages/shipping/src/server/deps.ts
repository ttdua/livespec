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
import type { ShippingTables } from "../store/schema.ts";
import type { ChangeQueue } from "./change-queue.ts";
import type {
  ShipChanges,
  ShipDocs,
  ShipForge,
  ShipGates,
  ShipIssueLinks,
  ShipRepo,
  ShipmentRepository,
  ShipmentRepositoryFactory,
} from "./ports.ts";

export type ShippingDeps = Readonly<{
  db: Kysely<OutboxTables & ShippingTables>;
  repos: ShipmentRepositoryFactory;
  changes: ShipChanges;
  gates: ShipGates;
  docs: ShipDocs;
  repo: ShipRepo;
  forge: ShipForge;
  issueLinks: ShipIssueLinks;
  /** The one queue of the application, shared with the effect handlers. */
  queue: ChangeQueue;
  clock: Clock;
  ids: IdGenerator;
  bus: EventBus;
  logger: Logger;
  tracer: Tracer;
}>;

export type ShipmentUnit = UnitOfWork<OutboxTables & ShippingTables, DomainEvent>;

/** What writing a shipment inside a caller's unit needs. */
export type ShipInUnitDeps = Pick<ShippingDeps, "repos" | "clock" | "ids">;

/** Repository on the outer store; never call it inside a unit (single connection). */
export const readRepo = (deps: Pick<ShippingDeps, "repos" | "db">): ShipmentRepository =>
  deps.repos(deps.db);

/** Repository bound to the unit's transaction. */
export function unitRepo(
  deps: Pick<ShippingDeps, "repos">,
  unit: ShipmentUnit,
): ShipmentRepository {
  const trx: Kysely<OutboxTables & ShippingTables> = unit.trx;
  return deps.repos(trx);
}
