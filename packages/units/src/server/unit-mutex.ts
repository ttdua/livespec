import type { UnitId } from "@livespec/contracts";

/** One in-process queue per unit id: callers for the same unit run one after the other. */
export type UnitMutex = <T>(unitId: UnitId, run: () => Promise<T>) => Promise<T>;

export function createUnitMutex(): UnitMutex {
  const tails = new Map<UnitId, Promise<void>>();
  return async (unitId, run) => {
    const previous = tails.get(unitId) ?? Promise.resolve();
    const mine = Promise.withResolvers<void>();
    const tail = previous.then(() => mine.promise);
    tails.set(unitId, tail);
    try {
      await previous;
      return await run();
    } finally {
      mine.resolve();
      if (tails.get(unitId) === tail) tails.delete(unitId);
    }
  };
}
