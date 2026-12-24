import type { Logger, TimerHandle, Timers } from "@livespec/contracts";
import { errorName } from "./error-name.ts";
import { LONGEST_DELAY_MS, RETRY_DELAYS_MS } from "./retry-delays.ts";

export type DriverDeps = {
  /** Performs the next step of a key; `again` runs it once more at once. */
  step(key: string): Promise<"again" | "wait">;
  /**
   * Runs when a step has thrown once more than there are retries, and after each later throw
   * until a step succeeds. When it throws, the key runs again after the longest delay. It does
   * not run once the driver is disposed.
   */
  failed(key: string): Promise<void>;
  readonly timers: Timers;
  readonly logger: Logger;
};

export type Driver = {
  /** Lets steps run, starting with the requests made before. */
  open(): void;
  /**
   * Runs a step of `key`, or one more after the running one. While a retry of the key is armed,
   * the retry answers the request.
   */
  request(key: string): void;
  /**
   * Like `request`, but does not wait for an armed retry and counts the key's failures afresh; a
   * running step that then throws is not counted.
   */
  runNow(key: string): void;
  /** For `failed`: runs the key again after the longest delay, unless `runNow` asked meanwhile. */
  retryLater(key: string): void;
  /** Resolves when no step is running; an armed retry is not waited for. */
  idle(): Promise<void>;
  /** Cancels the retries and waits for the running steps; no step starts afterwards. */
  dispose(): Promise<void>;
};

type Slot = {
  wanted: boolean;
  failures: number;
  /** The running step was overtaken by `runNow`. */
  overtaken: boolean;
  running?: Promise<void> | undefined;
  retry?: TimerHandle | undefined;
};

/** One step at a time per key; keys run side by side. */
export function createDriver(d: DriverDeps): Driver {
  const slots = new Map<string, Slot>();
  const kept = new Set<string>();
  let opened = false;
  let disposed = false;

  const start = (key: string, slot: Slot): void => {
    if (disposed || slot.running !== undefined || slot.retry !== undefined) return;
    slot.running = Promise.resolve().then(() => drain(key, slot));
  };

  const arm = (key: string, slot: Slot, delay: number): void => {
    if (disposed || slot.retry !== undefined) return;
    slot.retry = d.timers.setTimeout(() => {
      slot.retry = undefined;
      slot.wanted = true;
      start(key, slot);
    }, delay);
  };

  const retryLater = (key: string): void => {
    const slot = slots.get(key);
    if (slot !== undefined && !slot.overtaken) arm(key, slot, LONGEST_DELAY_MS);
  };

  const failedStep = async (key: string, slot: Slot, error: unknown): Promise<void> => {
    d.logger.warn("fix loop step failed", { key, code: "step-failed", error: errorName(error) });
    if (disposed || slot.overtaken) return;
    const delay = RETRY_DELAYS_MS[slot.failures];
    if (delay !== undefined) {
      slot.failures += 1;
      arm(key, slot, delay);
      return;
    }
    try {
      await d.failed(key);
    } catch (failure) {
      d.logger.error("fix loop halt failed", {
        key,
        code: "halt-failed",
        error: errorName(failure),
      });
      retryLater(key);
    }
  };

  const runnable = (slot: Slot) => slot.wanted && !disposed && slot.retry === undefined;

  const drain = async (key: string, slot: Slot): Promise<void> => {
    while (runnable(slot)) {
      slot.wanted = false;
      slot.overtaken = false;
      try {
        const next = await d.step(key);
        slot.failures = 0;
        if (next === "again") slot.wanted = true;
      } catch (error) {
        await failedStep(key, slot, error);
      }
    }
    slot.running = undefined;
  };

  const running = () => [...slots.values()].flatMap((s) => (s.running ? [s.running] : []));

  const idle = async (): Promise<void> => {
    for (let busy = running(); busy.length > 0; busy = running()) await Promise.all(busy);
  };

  const request = (key: string): void => {
    if (disposed) return;
    if (!opened) {
      kept.add(key);
      return;
    }
    const slot = slots.get(key) ?? { wanted: false, failures: 0, overtaken: false };
    slots.set(key, slot);
    slot.wanted = true;
    start(key, slot);
  };

  const runNow = (key: string): void => {
    const slot = slots.get(key);
    if (slot !== undefined) {
      d.timers.clearTimeout(slot.retry);
      slot.retry = undefined;
      slot.failures = 0;
      slot.overtaken = slot.running !== undefined;
    }
    request(key);
  };

  return {
    open() {
      opened = true;
      for (const key of kept) request(key);
      kept.clear();
    },
    request,
    runNow,
    retryLater,
    idle,
    async dispose() {
      disposed = true;
      for (const slot of slots.values()) d.timers.clearTimeout(slot.retry);
      await idle();
    },
  };
}
