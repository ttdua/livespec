import type { ChangeId } from "@livespec/contracts";

/**
 * Runs the work of one change at a time, first in first out; changes are independent. Work must
 * not call `run` for its own change: it would wait for itself.
 */
export type ChangeQueue = {
  /** Settles as `work` does; a rejection frees the change. */
  run<T>(changeId: ChangeId, work: () => Promise<T>): Promise<T>;
};

export function createChangeQueue(): ChangeQueue {
  const tails = new Map<ChangeId, Promise<unknown>>();
  return {
    run<T>(changeId: ChangeId, work: () => Promise<T>): Promise<T> {
      const result = (tails.get(changeId) ?? Promise.resolve()).then(() => work());
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(changeId, tail);
      void tail.then(() => {
        if (tails.get(changeId) === tail) tails.delete(changeId);
        return undefined;
      });
      return result;
    },
  };
}
