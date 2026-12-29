/** Runs the work of one key one item at a time, in call order; different keys run side by side. */
export type KeyedSerial<K> = <T>(key: K, work: () => Promise<T>) => Promise<T>;

const ignore = (): void => undefined;

export function createKeyedSerial<K>(): KeyedSerial<K> {
  const tails = new Map<K, Promise<void>>();
  return (key, work) => {
    const result = (tails.get(key) ?? Promise.resolve()).then(work);
    const tail = result.then(ignore, ignore);
    tails.set(key, tail);
    void tail.finally(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}
