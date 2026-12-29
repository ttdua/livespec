import type { SessionId } from "@livespec/contracts";

/** Runs the work of one key one item at a time, in call order; different keys run side by side. */
export type KeyedSerial<K> = {
  run<T>(key: K, work: () => Promise<T>): Promise<T>;
  busy(): boolean;
  /** Resolves once nothing is queued or running, work queued meanwhile included. */
  idle(): Promise<void>;
};

/** Runs the work of one session one item at a time. */
export type SessionSerial = KeyedSerial<SessionId>;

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
      void tail.finally(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      return result;
    },
    busy: () => tails.size > 0,
    async idle() {
      while (tails.size > 0) await Promise.all(tails.values());
    },
  };
}

export const createSessionSerial = (): SessionSerial => createKeyedSerial<SessionId>();
