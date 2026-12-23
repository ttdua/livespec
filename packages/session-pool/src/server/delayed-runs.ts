import type { PoolTimers } from "./deps.ts";

/** At most one waiting run per key. */
export type DelayedRuns<K> = {
  /**
   * Runs `run` once after `ms` milliseconds, in place of the key's waiting run; does nothing
   * after `dispose`. `run` must not throw.
   */
  arm(key: K, ms: number, run: () => void): void;
  /** Drops the key's waiting run; does nothing without one. */
  cancel(key: K): void;
  /** Drops every waiting run and arms none afterwards. */
  dispose(): void;
};

export function createDelayedRuns<K>(timers: PoolTimers): DelayedRuns<K> {
  const waiting = new Map<K, { cancel(): void }>();
  let disposed = false;

  function cancel(key: K): void {
    waiting.get(key)?.cancel();
    waiting.delete(key);
  }

  return {
    arm(key, ms, run) {
      if (disposed) return;
      cancel(key);
      waiting.set(
        key,
        timers.after(ms, () => {
          waiting.delete(key);
          run();
        }),
      );
    },
    cancel,
    dispose() {
      disposed = true;
      for (const key of waiting.keys()) cancel(key);
    },
  };
}
