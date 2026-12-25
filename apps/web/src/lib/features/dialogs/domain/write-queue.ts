export interface WriteQueue {
  /**
   * Runs `write` once every earlier write has ended, whether it succeeded or failed, and settles
   * as `write` does.
   */
  run<T>(write: () => Promise<T>): Promise<T>;
}

/** Runs the writes of one draft one at a time, in the order they were asked for. */
export function createWriteQueue(): WriteQueue {
  let last: Promise<unknown> = Promise.resolve();
  return {
    run(write) {
      const done = last.then(write);
      last = done.catch(() => undefined);
      return done;
    },
  };
}
