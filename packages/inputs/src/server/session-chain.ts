import type { SessionId } from "@livespec/contracts";

/** Serializes async work per session; a run on several ids waits for all of them. */
export type SessionChains = {
  run<T>(ids: readonly SessionId[], fn: () => Promise<T>): Promise<T>;
};

const ignore = (): void => undefined;

/**
 * Per-id promise tails. A run waits on the current tails of all its ids and
 * becomes the new tail of each in the same synchronous step, so there is no
 * lock order to invert and opposite multi-id runs cannot deadlock.
 */
export function createSessionChains(): SessionChains {
  const tails = new Map<SessionId, Promise<void>>();
  return {
    run<T>(ids: readonly SessionId[], fn: () => Promise<T>): Promise<T> {
      const unique = [...new Set(ids)];
      const result = Promise.all(unique.map((id) => tails.get(id) ?? Promise.resolve())).then(fn);
      const done = result.then(ignore, ignore);
      for (const id of unique) tails.set(id, done);
      void done.finally(() => {
        for (const id of unique) if (tails.get(id) === done) tails.delete(id);
      });
      return result;
    },
  };
}
