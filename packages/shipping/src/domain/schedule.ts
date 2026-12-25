import type { ChecksVerdict } from "./merge-checks.ts";

export const READ_FAST_MS = 30_000;
export const READ_SLOW_MS = 300_000;

/** When to read a pull request again after a read at `now` that gave `verdict`. */
export function nextReadAt(verdict: ChecksVerdict, now: Date): Date {
  const wait = verdict === "checks-pending" ? READ_FAST_MS : READ_SLOW_MS;
  return new Date(now.getTime() + wait);
}
