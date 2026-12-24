import type { ProjectId } from "@livespec/contracts";

export type ReadOutcome = "stored" | "failed";

export type ReadWatch = {
  /** Resolves when no read is registered for any watched key, or the watch is stopped. */
  readonly settled: Promise<void>;
  /**
   * The outcome of the last read that owned the key; none while a read of the key runs, and none
   * for a key whose read was still running when the watch ended.
   */
  outcome(key: string): ReadOutcome | undefined;
  /** Ends the watch; it keeps the outcomes it has and takes no more. */
  stop(): void;
};

/**
 * Which read is registered for each key. A read is any object; its identity tells the reads
 * apart.
 */
export type RunningReads = {
  readonly closed: boolean;
  /** Makes `read` the owner of the keys, taking them from any other read; nothing once closed. */
  register(keys: readonly string[], read: object): void;
  current(key: string): object | undefined;
  owns(key: string, read: object): boolean;
  /** Ends the read's ownership and hands `outcome` to the watches of the keys it still owned. */
  release(read: object, outcome: ReadOutcome): void;
  watch(keys: readonly string[]): ReadWatch;
  /** Drops every key, stops every watch and refuses later registrations. */
  close(): void;
};

/** The key of a number of a project. */
export const readKey = (projectId: ProjectId, number: number): string => `${projectId} ${number}`;

type Watcher = {
  readonly keys: readonly string[];
  readonly outcomes: Map<string, ReadOutcome>;
  readonly end: () => void;
};

export function createRunningReads(): RunningReads {
  const owners = new Map<string, object>();
  const watchers = new Set<Watcher>();
  let closed = false;

  const endIfIdle = (watcher: Watcher) => {
    if (watcher.keys.some((key) => owners.has(key))) return;
    watchers.delete(watcher);
    watcher.end();
  };
  const stop = (watcher: Watcher) => {
    watchers.delete(watcher);
    watcher.end();
  };

  return {
    get closed() {
      return closed;
    },
    register(keys, read) {
      if (closed) return;
      for (const key of keys) {
        owners.set(key, read);
        for (const watcher of watchers) watcher.outcomes.delete(key);
      }
    },
    current: (key) => owners.get(key),
    owns: (key, read) => owners.get(key) === read,
    release(read, outcome) {
      const released = [...owners].flatMap(([key, owner]) => (owner === read ? [key] : []));
      for (const key of released) owners.delete(key);
      for (const watcher of watchers) {
        for (const key of released) {
          if (watcher.keys.includes(key)) watcher.outcomes.set(key, outcome);
        }
        endIfIdle(watcher);
      }
    },
    watch(keys) {
      const { promise, resolve } = Promise.withResolvers<void>();
      const watcher: Watcher = { keys, outcomes: new Map(), end: () => resolve() };
      watchers.add(watcher);
      endIfIdle(watcher);
      return {
        settled: promise,
        outcome: (key) => watcher.outcomes.get(key),
        stop: () => stop(watcher),
      };
    },
    close() {
      closed = true;
      owners.clear();
      for (const watcher of watchers) stop(watcher);
    },
  };
}
