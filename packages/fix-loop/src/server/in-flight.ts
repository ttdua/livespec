/** Tracks, in memory, the work under way per key. */
export type InFlight<K> = {
  /** Marks work on `key` as under way until the returned function runs. */
  enter(key: K): () => void;
  /** The returned function says whether `key` has had no work under way since this call. */
  watch(key: K): () => boolean;
};

export function createInFlight<K>(): InFlight<K> {
  const running = new Map<K, number>();
  const entered = new Map<K, number>();
  return {
    enter(key) {
      running.set(key, (running.get(key) ?? 0) + 1);
      entered.set(key, (entered.get(key) ?? 0) + 1);
      return () => {
        const left = (running.get(key) ?? 1) - 1;
        if (left === 0) running.delete(key);
        else running.set(key, left);
      };
    },
    watch(key) {
      const busy = running.has(key);
      const seen = entered.get(key);
      return () => !busy && entered.get(key) === seen;
    },
  };
}
