import { createSerial } from "./serial.ts";

export type TuningQueue = {
  /** Queues `fn` unless a run already waits; that waiting run reads the latest data anyway. */
  enqueue(fn: () => Promise<void>): void;
  /** Runs `fn` exclusively with the queued runs, without coalescing, and returns its result. */
  run<T>(fn: () => Promise<T>): Promise<T>;
  /** Resolves once every queued run has finished. */
  idle(): Promise<void>;
};

/** One run at a time on a queue of its own; at most one run waits. Callers catch failures. */
export function createTuningQueue(): TuningQueue {
  const serial = createSerial();
  let waiting = false;
  let tail: Promise<unknown> = Promise.resolve();
  const settle = (p: Promise<unknown>): void => {
    tail = p.catch(() => undefined);
  };
  return {
    enqueue(fn) {
      if (waiting) return;
      waiting = true;
      settle(
        serial(async () => {
          waiting = false;
          await fn();
        }),
      );
    },
    run(fn) {
      const result = serial(fn);
      settle(result);
      return result;
    },
    async idle() {
      let seen: Promise<unknown>;
      do {
        seen = tail;
        await seen;
      } while (seen !== tail);
    },
  };
}
