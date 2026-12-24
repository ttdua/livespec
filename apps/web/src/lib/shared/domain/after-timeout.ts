/** Calls `f` once in `ms` and returns its cancel. */
export type After = (ms: number, f: () => void) => () => void;

/** `After` on the timers of the platform. */
export const afterTimeout: After = (ms, f) => {
  const timer = setTimeout(f, ms);
  return () => clearTimeout(timer);
};
