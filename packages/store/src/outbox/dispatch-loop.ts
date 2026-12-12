import type { Clock } from "../clock";

/** Injectable timer source; replace in tests. */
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
  /** Bumped by start/stop so a `start()` that outlived a `stop()` does nothing. */
  #generation = 0;
  #cancelTimer: (() => void) | undefined;
  readonly #options: DispatchLoopOptions;

  constructor(options: DispatchLoopOptions) {
    this.#options = options;
  }

  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    const generation = ++this.#generation;
    try {
      await this.#options.recover();
    } catch (error) {
      if (generation === this.#generation) this.#started = false;
      throw error;
    }
    if (generation !== this.#generation) return;
    await this.#run("start");
  }

  wake(): Promise<void> {
    return this.#started ? this.#run("wake") : Promise.resolve();
  }

  async stop(): Promise<void> {
    this.#started = false;
    this.#generation++;
    this.#clearTimer();
    await this.#inFlight;
  }

  #run(trigger: RunTrigger): Promise<void> {
    if (this.#inFlight !== undefined) {
      this.#rerun = true;
      return this.#inFlight;
    }
    this.#options.onRun?.(trigger);
    const run = this.#execute();
    this.#inFlight = run;
    return run;
  }

  async #execute(): Promise<void> {
    let again = true;
    while (again) {
      this.#rerun = false;
      try {
        await this.#options.runDue();
      } catch (error) {
        this.#options.onError(error);
      }
      await this.#scheduleNext();
      again = this.#rerunRequested() && this.#isStarted();
      // Cleared in the same synchronous step as the final rerun check: no wake can slip in between.
      if (!again) this.#inFlight = undefined;
    }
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
    if (dueAt === undefined || !this.#isStarted()) return;
    const delayMs = Math.max(0, dueAt - this.#options.clock.now().getTime());
    this.#cancelTimer = this.#options.scheduler.schedule(() => {
      this.#cancelTimer = undefined;
      if (this.#started) void this.#run("timer");
    }, delayMs);
  }

  // Read through methods: TypeScript keeps the narrowing from earlier assignments/checks across
  // `await`, although `start`/`stop`/`wake` can change these fields while a run is suspended.
  #isStarted(): boolean {
    return this.#started;
  }

  #rerunRequested(): boolean {
    return this.#rerun;
  }

  #clearTimer(): void {
    this.#cancelTimer?.();
    this.#cancelTimer = undefined;
  }
}
