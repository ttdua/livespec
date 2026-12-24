import type {
  Clock,
  DomainError,
  EventBus,
  ForgePort,
  IdGenerator,
  Logger,
  ProjectId,
  RepoRef,
  Result,
  Timers,
  Tracer,
} from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ForgeItemCopy } from "../domain/forge-item.ts";
import type { ForgeItemsTables } from "../store/schema.ts";

/** The forge and repository of a project. */
export interface ForgeItemsForge {
  forProject(
    projectId: ProjectId,
  ): Promise<Result<{ forge: Pick<ForgePort, "getItems">; repo: RepoRef }, DomainError<string>>>;
}

/** What is stored for some numbers of a project. */
export type StoredForgeItems = Readonly<{
  copies: ReadonlyMap<number, ForgeItemCopy>;
  /** When each number without a copy was last found missing. */
  misses: ReadonlyMap<number, Date>;
}>;

/**
 * Storage of copies and misses over the outer store or a unit's transaction. Inside a unit,
 * build it on the unit's transaction: the store has one connection, so the outer store would
 * deadlock.
 */
export interface ForgeItemRepository {
  /** One query per table whatever the number of numbers; none for no numbers. */
  find(projectId: ProjectId, numbers: readonly number[]): Promise<StoredForgeItems>;
  /** Stores the copy and removes the miss of its number. */
  saveCopy(projectId: ProjectId, copy: ForgeItemCopy): Promise<void>;
  /** Remembers a missing number; does nothing for a number that has a copy. */
  saveMiss(projectId: ProjectId, number: number, checkedAt: Date): Promise<void>;
}

export type ForgeItemsDb = OutboxTables & ForgeItemsTables;

export type ForgeItemsServiceDeps = {
  readonly db: Kysely<ForgeItemsDb>;
  readonly forge: ForgeItemsForge;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};
