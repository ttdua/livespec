import type { Clock } from "@livespec/contracts";

/** The wall clock plus an offset that only `advance` moves; the seeds use it to order rows. */
export interface FixtureClock extends Clock {
  /** Moves the clock forward by `ms`; no waiting. */
  advance(ms: number): void;
  /** Back to the wall clock; for unit tests only (the fixture reset never calls it). */
  reset(): void;
}

/** `base` is the time source behind the offset; it defaults to the wall clock and exists so tests can fake it. */
export function createFixtureClock(base: () => number = Date.now): FixtureClock {
  let offsetMs = 0;
  return {
    now: () => new Date(base() + offsetMs),
    advance(ms) {
      offsetMs += ms;
    },
    reset() {
      offsetMs = 0;
    },
  };
}
