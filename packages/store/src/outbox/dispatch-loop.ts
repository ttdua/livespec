import type { Clock } from "../clock";

/** Runs `callback` after `delayMs`; returns a function that cancels it. */
export interface Scheduler {
  /** Runs `callback` after `delayMs`; returns a function that cancels it. */
  schedule(callback: () => void, delayMs: number): () => void;
}

export const defaultScheduler: Scheduler = {
  schedule(callback, delayMs) {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};

export type RunTrigger = "start" | "wake" | "timer";

export interface DispatchLoopOptions {
  readonly recover: () => Promise<number>;
  readonly runDue: () => Promise<number>;
  readonly nextDueAt: () => Promise<number | undefined>;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  readonly onError: (error: unknown) => void;
  /** Internal test hook: called when a run begins, with what triggered it. */
  readonly onRun?: (trigger: RunTrigger) => void;
}

/** Serialises runs, coalesces wake-ups and schedules the next run at the earliest due time. */
export class DispatchLoop {
  #started = false;
  #inFlight: Promise<void> | undefined;
  #rerun = false;
  #cancelTimer: (() => void) | undefined;
  readonly #options: DispatchLoopOptions;

  constructor(options: DispatchLoopOptions) {
    this.#options = options;
  }

  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    try {
      await this.#options.recover();
    } catch (error) {
      this.#started = false;
      throw error;
    }
    await this.#run("start");
  }

  wake(): Promise<void> {
    return this.#started ? this.#run("wake") : Promise.resolve();
  }

  async stop(): Promise<void> {
    this.#started = false;
    this.#clearTimer();
    await this.#inFlight;
  }

  #run(trigger: RunTrigger): Promise<void> {
    if (this.#inFlight) {
      this.#rerun = true;
      return this.#inFlight;
    }
    this.#options.onRun?.(trigger);
    const run = this.#execute().finally(() => {
      this.#inFlight = undefined;
    });
    this.#inFlight = run;
    return run;
  }

  async #execute(): Promise<void> {
    do {
      this.#rerun = false;
      try {
        await this.#options.runDue();
      } catch (error) {
        this.#options.onError(error);
      }
      await this.#scheduleNext();
    } while (this.#rerun && this.#started);
  }

  async #scheduleNext(): Promise<void> {
    this.#clearTimer();
    if (!this.#started) return;
    let dueAt: number | undefined;
    try {
      dueAt = await this.#options.nextDueAt();
    } catch (error) {
      this.#options.onError(error);
      return;
    }
    if (dueAt === undefined || !this.#started) return;
    const delayMs = Math.max(0, dueAt - this.#options.clock.now().getTime());
    this.#cancelTimer = this.#options.scheduler.schedule(() => {
      this.#cancelTimer = undefined;
      if (this.#started) void this.#run("timer");
    }, delayMs);
  }

  #clearTimer(): void {
    this.#cancelTimer?.();
    this.#cancelTimer = undefined;
  }
}
