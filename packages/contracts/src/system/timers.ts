import { timerHandleBrand, type TimerHandle, type Timers } from "../ports/timers/port.ts";

const armed = new WeakMap<TimerHandle, ReturnType<typeof setTimeout>>();

/** Runtime timer adapter; the only place a real `setTimeout` is armed for the port. */
export const systemTimers: Timers = {
  setTimeout(fn, ms) {
    const handle: TimerHandle = Object.freeze({ [timerHandleBrand]: true as const });
    armed.set(
      handle,
      setTimeout(() => {
        armed.delete(handle);
        fn();
      }, ms),
    );
    return handle;
  },
  clearTimeout(handle) {
    if (handle === undefined) return;
    const timer = armed.get(handle);
    if (timer === undefined) return;
    armed.delete(handle);
    clearTimeout(timer);
  },
};
