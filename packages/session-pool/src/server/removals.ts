/** The removals of scratch folders that nobody waits for until the pool is disposed. */
export type Removals = {
  track(p: Promise<void>): void;
  /** Resolves once no tracked removal is running, those tracked meanwhile included. */
  idle(): Promise<void>;
};

export function createRemovals(): Removals {
  const running = new Set<Promise<void>>();
  return {
    track(p) {
      const settled = p.then(
        () => void running.delete(settled),
        () => void running.delete(settled),
      );
      running.add(settled);
    },
    async idle() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
