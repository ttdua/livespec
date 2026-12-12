/** Runs jobs of the same key one at a time, in call order; keys are independent. */
export type SerialQueue = {
  run<T>(key: string, fn: () => Promise<T>): Promise<T>;
};

export function createSerialQueue(): SerialQueue {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run<T>(key: string, fn: () => Promise<T>): Promise<T> {
      const result = (tails.get(key) ?? Promise.resolve()).then(() => fn());
      const tail = result.catch(() => {});
      tails.set(key, tail);
      void tail.finally(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      return result;
    },
  };
}
