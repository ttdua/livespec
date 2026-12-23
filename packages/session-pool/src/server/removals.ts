import type { Logger } from "@livespec/contracts";
import { errorName } from "../error-name.ts";

/** The removals of scratch folders that nobody waits for until the pool is disposed. */
export type Removals = {
  /** Follows the removal to its end; a rejection is logged by its error name. */
  track(p: Promise<void>): void;
  /** Resolves once no tracked removal is running, those tracked meanwhile included. */
  idle(): Promise<void>;
};

export function createRemovals(logger: Pick<Logger, "warn">): Removals {
  const running = new Set<Promise<void>>();
  return {
    track(p) {
      const settled = p.then(
        () => void running.delete(settled),
        (error: unknown) => {
          logger.warn("session scratch removal failed", { error: errorName(error) });
          running.delete(settled);
        },
      );
      running.add(settled);
    },
    async idle() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
