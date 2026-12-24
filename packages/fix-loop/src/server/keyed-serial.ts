/** Runs the work of one key one item at a time, in call order; different keys run side by side. */
export type KeyedSerial<K> = {
  run<T>(key: K, work: () => Promise<T>): Promise<T>;
};

export function createKeyedSerial<K>(): KeyedSerial<K> {
  const tails = new Map<K, Promise<unknown>>();
  return {
    run(key, work) {
      const previous = tails.get(key) ?? Promise.resolve();
      const result = previous.then(work);
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(key, tail);
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key);
        return undefined;
      });
      return result;
    },
  };
}
