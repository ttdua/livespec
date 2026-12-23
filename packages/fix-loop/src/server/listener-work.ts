import type { Logger } from "@livespec/contracts";
import { errorName } from "./error-name.ts";

/** The work of listeners that nobody awaits when they are called. */
export type ListenerWork = {
  /** Follows the work to its end; a rejection is logged by its error name. */
  follow(work: Promise<void>): void;
  busy(): boolean;
  /** Resolves once no followed work is running, work followed meanwhile included. */
  idle(): Promise<void>;
};

export function createListenerWork(logger: Pick<Logger, "warn">): ListenerWork {
  const running = new Set<Promise<void>>();
  return {
    follow(work) {
      const settled: Promise<void> = work.then(
        () => void running.delete(settled),
        (error: unknown) => {
          logger.warn("fix loop listener failed", {
            code: "listener-failed",
            error: errorName(error),
          });
          running.delete(settled);
        },
      );
      running.add(settled);
    },
    busy: () => running.size > 0,
    async idle() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
