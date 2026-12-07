import type { Clock } from "../ports/clock/port.ts";

/** Wall-clock adapter; the only place a real `Date` is read. */
export const systemClock: Clock = {
  now: () => new Date(),
};
