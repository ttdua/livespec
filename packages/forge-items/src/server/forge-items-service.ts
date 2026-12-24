import type { ProjectId } from "@livespec/contracts";
import type { ForgeItemRef } from "@livespec/references";
import {
  answerOf,
  isDue,
  type ForgeItemAnswer,
  type ForgeItemLookup,
  type LoadMode,
} from "../domain/forge-item.ts";
import { sqliteForgeItemRepository } from "../store/forge-item-repository.ts";
import { createForgeReader, type ForgeReader } from "./forge-reader.ts";
import type { ForgeItemsServiceDeps, StoredForgeItems } from "./ports.ts";
import { createRunningReads, readKey, type ReadWatch, type RunningReads } from "./running-reads.ts";

export type { ForgeItemsDb, ForgeItemsServiceDeps } from "./ports.ts";

const WAIT_LIMIT_MS = 10_000;

export type ForgeItemsService = {
  /**
   * Reads what `mode` asks for from the forge, waits for it at most `waitMs` (10 000 ms when
   * not given, never longer) and answers each item in input order from what is stored. Never
   * fails because of the forge.
   */
  load(
    projectId: ProjectId,
    items: readonly ForgeItemRef[],
    mode: LoadMode,
    waitMs?: number,
  ): Promise<readonly ForgeItemAnswer[]>;
  /** Answers from the stored copies only, in input order; never reads the forge or writes. */
  lookup(projectId: ProjectId, items: readonly ForgeItemRef[]): Promise<readonly ForgeItemLookup[]>;
  /**
   * Stops all reading: running reads are dropped and waiting loads answer from what is stored.
   * Resolves when those loads and a running store write have ended, without waiting for the forge.
   */
  close(): Promise<void>;
};

type Parts = Readonly<{
  deps: ForgeItemsServiceDeps;
  reads: RunningReads;
  reader: ForgeReader;
}>;

type LoadRequest = Readonly<{
  projectId: ProjectId;
  numbers: readonly number[];
  mode: LoadMode;
  waitMs: number;
}>;

const readTimeOf = ({ copies, misses }: StoredForgeItems, number: number) =>
  copies.get(number)?.readAt ?? misses.get(number);

/**
 * Joins the running reads of the numbers, unless the mode is `after-write`, and registers one
 * read for the others that `wanted` accepts. Registers without awaiting anything.
 * Returns the numbers that have a read to wait for, whether or not it could be started.
 */
function claim(
  { deps, reads, reader }: Parts,
  { projectId, numbers, mode }: LoadRequest,
  wanted: (number: number) => boolean,
): ReadonlySet<number> {
  const joined = numbers.filter(
    (n) => mode !== "after-write" && reads.current(readKey(projectId, n)) !== undefined,
  );
  const own = numbers.filter((n) => !joined.includes(n) && wanted(n));
  if (own.length > 0 && !reads.closed) {
    const read = { projectId, numbers: own, readAt: deps.clock.now() };
    reads.register(
      own.map((n) => readKey(projectId, n)),
      read,
    );
    void reader.read(read);
  }
  return new Set([...joined, ...own]);
}

async function waitAtMost(deps: ForgeItemsServiceDeps, watch: ReadWatch, ms: number) {
  const timer = deps.timers.setTimeout(() => watch.stop(), ms);
  await watch.settled;
  deps.timers.clearTimeout(timer);
}

/** Starts or joins the reads of a load, waits for them and returns what is then stored. */
async function readAndWait(parts: Parts, request: LoadRequest) {
  const { deps, reads } = parts;
  const { projectId, numbers, mode, waitMs } = request;
  let wanted = (_number: number) => true;
  if (mode === "if-old") {
    const before = await sqliteForgeItemRepository(deps.db).find(projectId, numbers);
    wanted = (n) => isDue(readTimeOf(before, n), deps.clock.now());
  }
  const needed = claim(parts, request, wanted);
  const watch = reads.watch(numbers.map((n) => readKey(projectId, n)));
  await waitAtMost(deps, watch, waitMs);
  const stored = await sqliteForgeItemRepository(deps.db).find(projectId, numbers);
  return { stored, needed, watch };
}

async function loadItems(
  parts: Parts,
  items: readonly ForgeItemRef[],
  request: LoadRequest,
): Promise<readonly ForgeItemAnswer[]> {
  const { stored, needed, watch } = await readAndWait(parts, request);
  return items.map(({ kind, number }) => {
    const outcome = watch.outcome(readKey(request.projectId, number));
    const checked = outcome === "stored" || (outcome === undefined && !needed.has(number));
    return answerOf(kind, stored.copies.get(number), stored.misses.has(number) && checked);
  });
}

async function lookupItems(
  deps: ForgeItemsServiceDeps,
  projectId: ProjectId,
  items: readonly ForgeItemRef[],
): Promise<readonly ForgeItemLookup[]> {
  const stored = await sqliteForgeItemRepository(deps.db).find(
    projectId,
    items.map((item) => item.number),
  );
  const now = deps.clock.now();
  return items.map(({ kind, number }) => ({
    ...answerOf(kind, stored.copies.get(number), stored.misses.has(number)),
    due: isDue(readTimeOf(stored, number), now),
  }));
}

export function createForgeItemsService(deps: ForgeItemsServiceDeps): ForgeItemsService {
  const reads = createRunningReads();
  const parts: Parts = { deps, reads, reader: createForgeReader(deps, reads) };
  const loads = new Set<Promise<unknown>>();

  async function tracked<T>(load: Promise<T>): Promise<T> {
    loads.add(load);
    try {
      return await load;
    } finally {
      loads.delete(load);
    }
  }

  return {
    load(projectId, items, mode, waitMs = WAIT_LIMIT_MS) {
      const request = {
        projectId,
        numbers: [...new Set(items.map((item) => item.number))],
        mode,
        waitMs: Math.min(waitMs, WAIT_LIMIT_MS),
      };
      return deps.tracer.span("forge-items.load", () => tracked(loadItems(parts, items, request)), {
        "project.id": projectId,
        "item.count": items.length,
        "load.mode": mode,
      });
    },
    lookup: (projectId, items) => lookupItems(deps, projectId, items),
    async close() {
      reads.close();
      await Promise.allSettled(loads);
      await parts.reader.writesDone();
    },
  };
}
