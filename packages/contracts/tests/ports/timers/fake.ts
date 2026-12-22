import { timerHandleBrand, type TimerHandle, type Timers } from "../../../src/ports/timers/port.ts";

/** Timers that run nothing until `runPending` is called; they keep no notion of elapsed time. */
export class ManualTimers implements Timers {
  readonly #pending = new Map<TimerHandle, () => void>();

  setTimeout(fn: () => void, _ms: number): TimerHandle {
    const handle: TimerHandle = Object.freeze({ [timerHandleBrand]: true as const });
    this.#pending.set(handle, fn);
    return handle;
  }

  clearTimeout(handle: TimerHandle | undefined): void {
    if (handle !== undefined) this.#pending.delete(handle);
  }

  /** Number of armed timers that have not run or been cleared. */
  pending(): number {
    return this.#pending.size;
  }

  /** Runs the timers pending now in arming order; one armed meanwhile waits for the next call. */
  runPending(): number {
    const due = [...this.#pending];
    let ran = 0;
    for (const [handle, fn] of due) {
      if (!this.#pending.delete(handle)) continue;
      fn();
      ran += 1;
    }
    return ran;
  }
}
