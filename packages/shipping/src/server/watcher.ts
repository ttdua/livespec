import type { Logger } from "@livespec/contracts";
import type { Scheduler } from "@livespec/store";
import type { ShippingService } from "./shipping-service.ts";

/** Wait between the end of one synchronisation and the next. */
export const SYNC_INTERVAL_MS = 30_000;

/** Runs `sync` at start and again after each run, never two at once. */
export type ShippingWatcher = {
  start(): void;
  /** Cancels the next run and waits for the running one. */
  stop(): Promise<void>;
};

const defaultScheduler: Scheduler = {
  schedule(callback, delayMs) {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};

export function createShippingWatcher(deps: {
  service: Pick<ShippingService, "sync">;
  scheduler?: Scheduler;
  logger: Logger;
}): ShippingWatcher {
  const { service, logger, scheduler = defaultScheduler } = deps;
  let stopped = true;
  let cancelTimer: (() => void) | undefined;
  let running: Promise<void> | undefined;

  async function syncOnce(): Promise<void> {
    try {
      await service.sync();
    } catch (error) {
      const kind = error instanceof Error ? error.name : typeof error;
      logger.error("shipping synchronisation failed", { error: kind });
    }
  }

  async function run(): Promise<void> {
    await syncOnce();
    running = undefined;
    if (!stopped) cancelTimer = scheduler.schedule(begin, SYNC_INTERVAL_MS);
  }

  function begin(): void {
    cancelTimer = undefined;
    running = run();
  }

  return {
    start() {
      stopped = false;
      if (running === undefined && cancelTimer === undefined) begin();
    },
    async stop() {
      stopped = true;
      cancelTimer?.();
      cancelTimer = undefined;
      await running;
    },
  };
}
