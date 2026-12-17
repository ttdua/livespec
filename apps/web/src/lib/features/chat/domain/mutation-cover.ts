export interface MutationCover {
  /** Whether a mutation of the project runs, or its response is still being applied. */
  covered(projectId: string): boolean;
  /** Runs `mutation`; the project stays covered until `defer` released it after the response applied. */
  run<T>(projectId: string, mutation: () => Promise<T>): Promise<T>;
}

/**
 * Marks a project while one of its own mutations is in flight. The response of such a mutation
 * already carries the refreshed page and the reconnected live value, so the versions it brings
 * must not trigger a second read. `defer` runs its callback once the response's state changes
 * have been flushed.
 */
export function createMutationCover(defer: (release: () => void) => void): MutationCover {
  const running = new Map<string, number>();
  const release = (projectId: string): void => {
    const left = (running.get(projectId) ?? 1) - 1;
    if (left <= 0) running.delete(projectId);
    else running.set(projectId, left);
  };
  return {
    covered: (projectId) => running.has(projectId),
    async run(projectId, mutation) {
      running.set(projectId, (running.get(projectId) ?? 0) + 1);
      try {
        return await mutation();
      } finally {
        defer(() => release(projectId));
      }
    },
  };
}
