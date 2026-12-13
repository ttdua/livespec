import type { SessionId } from "@livespec/contracts";

/** Runs the work of one session one item at a time, in call order; different sessions run side by side. */
export type SessionSerial = {
  run<T>(s: SessionId, work: () => Promise<T>): Promise<T>;
  busy(): boolean;
  /** Resolves once nothing is queued or running, work queued meanwhile included. */
  idle(): Promise<void>;
};

export function createSessionSerial(): SessionSerial {
  const tails = new Map<SessionId, Promise<unknown>>();
  return {
    run(s, work) {
      const previous = tails.get(s) ?? Promise.resolve();
      const result = previous.then(work);
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(s, tail);
      void tail.finally(() => {
        if (tails.get(s) === tail) tails.delete(s);
      });
      return result;
    },
    busy: () => tails.size > 0,
    async idle() {
      while (tails.size > 0) await Promise.all(tails.values());
    },
  };
}
