import type { Logger, TimerHandle, Timers } from "@livespec/contracts";
import { errorName } from "./error-name.ts";
import { LONGEST_DELAY_MS, RETRY_DELAYS_MS } from "./retry-delays.ts";

/** The work of listeners that nobody awaits when they are called. */
export type ListenerWork = {
  /**
   * Runs the work and follows it to its end. A rejection is logged by its error name and the
   * work runs again after each of the retry delays, then at the longest one until it succeeds or
   * the work is disposed, so it has to be safe to repeat.
   */
  follow(work: () => Promise<void>): void;
  busy(): boolean;
  /** Resolves once no followed work is running; an armed retry is not waited for. */
  idle(): Promise<void>;
  /** Cancels the retries and waits for the running work; no work starts afterwards. */
  dispose(): Promise<void>;
};

export function createListenerWork(d: {
  readonly logger: Pick<Logger, "warn">;
  readonly timers: Timers;
}): ListenerWork {
  const running = new Set<Promise<void>>();
  const retries = new Set<TimerHandle>();
  let disposed = false;

  const retry = (work: () => Promise<void>, failures: number): void => {
    if (disposed) return;
    const delay = RETRY_DELAYS_MS[failures] ?? LONGEST_DELAY_MS;
    const handle = d.timers.setTimeout(() => {
      retries.delete(handle);
      run(work, failures + 1);
    }, delay);
    retries.add(handle);
  };

  const run = (work: () => Promise<void>, failures: number): void => {
    if (disposed) return;
    const settled: Promise<void> = work().then(
      () => void running.delete(settled),
      (error: unknown) => {
        d.logger.warn("fix loop listener failed", {
          code: "listener-failed",
          error: errorName(error),
        });
        running.delete(settled);
        retry(work, failures);
      },
    );
    running.add(settled);
  };

  const idle = async (): Promise<void> => {
    while (running.size > 0) await Promise.all(running);
  };

  return {
    follow: (work) => run(work, 0),
    busy: () => running.size > 0,
    idle,
    async dispose() {
      disposed = true;
      for (const handle of retries) d.timers.clearTimeout(handle);
      retries.clear();
      await idle();
    },
  };
}
