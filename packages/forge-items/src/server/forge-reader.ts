import type { DomainEvent, ForgeItem, ProjectId } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact, type UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import { applyGone, applyRead, type ForgeItemCopy } from "../domain/forge-item.ts";
import { sqliteForgeItemRepository } from "../store/forge-item-repository.ts";
import type { ForgeItemRepository, ForgeItemsDb, ForgeItemsServiceDeps } from "./ports.ts";
import { readKey, type RunningReads } from "./running-reads.ts";

/** One read of the forge; `readAt` is when it was registered. */
export type ForgeRead = Readonly<{
  projectId: ProjectId;
  numbers: readonly number[];
  readAt: Date;
}>;

export type ForgeReader = {
  /**
   * Asks the forge, stores the numbers the read still owns, releases them as `stored` or
   * `failed` and publishes the recorded events. Never rejects.
   */
  read(read: ForgeRead): Promise<void>;
  /** Resolves when the store writes in progress have ended. */
  writesDone(): Promise<void>;
};

type Unit = UnitOfWork<ForgeItemsDb, DomainEvent>;

/** Repository on the unit's transaction; the store's one connection forbids any other handle. */
function unitRepository(uow: Unit): ForgeItemRepository {
  const trx: Kysely<ForgeItemsDb> = uow.trx;
  return sqliteForgeItemRepository(trx);
}

function logFailure(
  deps: ForgeItemsServiceDeps,
  read: ForgeRead,
  code: string,
  detail: Readonly<{ errorName?: string }> = {},
): void {
  deps.logger.warn("forge items read failed", { projectId: read.projectId, code, ...detail });
}

/** The items the forge answers; nothing when it failed or the service closed meanwhile. */
async function askForge(
  deps: ForgeItemsServiceDeps,
  reads: RunningReads,
  read: ForgeRead,
): Promise<readonly ForgeItem[] | undefined> {
  try {
    const project = await deps.forge.forProject(read.projectId);
    if (!project.ok) {
      logFailure(deps, read, project.error.code);
      return undefined;
    }
    if (reads.closed) return undefined;
    const found = await project.value.forge.getItems(project.value.repo, read.numbers);
    if (found.ok) return found.value;
    logFailure(deps, read, found.error.code);
  } catch {
    logFailure(deps, read, "unavailable");
  }
  return undefined;
}

type NumberResult = Readonly<{
  number: number;
  previous: ForgeItemCopy | undefined;
  item: ForgeItem | undefined;
}>;

async function storeNumber(
  deps: ForgeItemsServiceDeps,
  uow: Unit,
  { projectId, readAt }: ForgeRead,
  { number, previous, item }: NumberResult,
): Promise<void> {
  const repository = unitRepository(uow);
  if (item === undefined) {
    if (previous === undefined) await repository.saveMiss(projectId, number, readAt);
    else await repository.saveCopy(projectId, applyGone(previous, readAt));
    return;
  }
  const { copy, changed } = applyRead(previous, item, readAt);
  await repository.saveCopy(projectId, copy);
  if (!changed) return;
  uow.recordEvent({
    id: deps.ids.next("event"),
    type: "forge-item.changed",
    occurredAt: deps.clock.now(),
    projectId,
    payload: { kind: copy.kind, number, version: copy.version },
  });
}

const owns = (reads: RunningReads, read: ForgeRead, number: number): boolean =>
  reads.owns(readKey(read.projectId, number), read);

/** Stores, in one transaction, the numbers the read still owns when each is written. */
const storeOwned = (
  deps: ForgeItemsServiceDeps,
  reads: RunningReads,
  read: ForgeRead,
  found: readonly ForgeItem[],
) =>
  transact(deps.db, deps.clock, async (uow: Unit) => {
    const byNumber = new Map(found.map((item) => [item.number, item]));
    const { copies } = await unitRepository(uow).find(read.projectId, read.numbers);
    for (const number of read.numbers) {
      if (!owns(reads, read, number)) continue;
      const result = { number, previous: copies.get(number), item: byNumber.get(number) };
      await storeNumber(deps, uow, read, result);
    }
  });

export function createForgeReader(deps: ForgeItemsServiceDeps, reads: RunningReads): ForgeReader {
  const writes = new Set<Promise<unknown>>();

  /** The events of the stored read, or nothing when it failed. */
  async function fetchAndStore(read: ForgeRead): Promise<readonly DomainEvent[] | undefined> {
    const found = await askForge(deps, reads, read);
    if (found === undefined) return undefined;
    if (!read.numbers.some((number) => owns(reads, read, number))) return [];
    const write = storeOwned(deps, reads, read, found);
    writes.add(write);
    try {
      return (await write).events;
    } catch (error) {
      const errorName = error instanceof Error ? error.name : typeof error;
      logFailure(deps, read, "store-failed", { errorName });
      return undefined;
    } finally {
      writes.delete(write);
    }
  }

  return {
    async read(read) {
      const events = await fetchAndStore(read);
      reads.release(read, events === undefined ? "failed" : "stored");
      await publishAfterCommit(deps.bus, events ?? [], deps.logger);
    },
    async writesDone() {
      await Promise.allSettled(writes);
    },
  };
}
