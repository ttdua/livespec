import { afterTimeout, type After } from "./after-timeout.ts";

/** Longest time one mutation holds back live reads, in ms. */
export const COVER_LIMIT_MS = 10_000;

export interface MutationCover<V> {
  /**
   * Whether a mutation of the project runs, or its response is still being applied. A mutation
   * covers for at most `COVER_LIMIT_MS`.
   */
  covered(projectId: string): boolean;
  /**
   * Runs `mutation`. `versions` is read once the mutation succeeded: what its response carried.
   * The project stays covered until `defer` released it after the response was applied. After
   * `COVER_LIMIT_MS` it is released without versions, while the mutation goes on: its late answer
   * or refusal still settles the call.
   */
  run<T>(projectId: string, mutation: () => Promise<T>, versions: () => V | undefined): Promise<T>;
  /** Calls `listener` when the project is released, with the versions of the last response. */
  onRelease(projectId: string, listener: (baseline: V | undefined) => void): () => void;
}

/**
 * Marks a project while one of its own mutations is in flight. The response of such a mutation
 * already carries the refreshed page and the reconnected live value, so those versions must not
 * trigger a second read; what happened besides is found by comparing against that baseline.
 * `after` measures the limit.
 */
export function createMutationCover<V>(
  defer: (release: () => void) => void,
  after: After = afterTimeout,
): MutationCover<V> {
  const running = new Map<string, number>();
  const baselines = new Map<string, V>();
  const listeners = new Map<string, Set<(baseline: V | undefined) => void>>();
  const release = (projectId: string): void => {
    const left = (running.get(projectId) ?? 1) - 1;
    if (left > 0) return void running.set(projectId, left);
    running.delete(projectId);
    const baseline = baselines.get(projectId);
    baselines.delete(projectId);
    for (const listener of listeners.get(projectId) ?? []) listener(baseline);
  };
  return {
    covered: (projectId) => running.has(projectId),
    onRelease(projectId, listener) {
      const set = listeners.get(projectId) ?? new Set();
      set.add(listener);
      listeners.set(projectId, set);
      return () => void set.delete(listener);
    },
    async run(projectId, mutation, versions) {
      running.set(projectId, (running.get(projectId) ?? 0) + 1);
      const limit = { passed: false };
      const cancelLimit = after(COVER_LIMIT_MS, () => {
        limit.passed = true;
        release(projectId);
      });
      try {
        const result = await mutation();
        const carried = limit.passed ? undefined : versions();
        if (carried !== undefined) baselines.set(projectId, carried);
        return result;
      } finally {
        cancelLimit();
        if (!limit.passed) defer(() => release(projectId));
      }
    },
  };
}
