import type { Clock } from "../clock";

/** Test-only helpers; not exported from the package. */

export interface FakeClock extends Clock {
  advance(ms: number): void;
  nowMs(): number;
}

export function createFakeClock(startMs: number): FakeClock {
  let current = startMs;
  return {
    now: () => new Date(current),
    nowMs: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
}

export interface ManualScheduler {
  schedule(callback: () => void, delayMs: number): () => void;
  /** Runs and clears every scheduled callback. */
  fire(): void;
  readonly pending: readonly { readonly delayMs: number }[];
}

export function createManualScheduler(): ManualScheduler {
  let timers: { callback: () => void; delayMs: number }[] = [];
  return {
    schedule: (callback, delayMs) => {
      const timer = { callback, delayMs };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    fire: () => {
      const due = timers;
      timers = [];
      for (const timer of due) timer.callback();
    },
    get pending() {
      return timers;
    },
  };
}

export interface Deferred {
  readonly promise: Promise<void>;
  resolve(): void;
}

export function createDeferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
