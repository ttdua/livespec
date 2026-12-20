/** Brand of a `TimerHandle`; lets adapters build handles without a type assertion. */
export const timerHandleBrand: unique symbol = Symbol("TimerHandle");

/** Opaque handle of an armed timer; only the `Timers` that issued it maps it to a timer. */
export interface TimerHandle {
  readonly [timerHandleBrand]: true;
}

/**
 * One-shot timers. Adapters: `systemTimers`; fake: `ManualTimers`.
 * `clearTimeout` accepts `undefined` and a spent handle and does nothing.
 */
export interface Timers {
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle | undefined): void;
}
