export const USAGE_WINDOWS = ["24h", "7d", "30d", "90d"] as const;

export type UsageWindow = (typeof USAGE_WINDOWS)[number];

const DAY_MS = 86_400_000;
const WINDOW_DAYS: Readonly<Record<UsageWindow, number>> = {
  "24h": 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

/** The query range of a window: `[now − length, now]`. */
export function windowRange(window: UsageWindow, now: Date): { from: Date; to: Date } {
  return { from: new Date(now.getTime() - WINDOW_DAYS[window] * DAY_MS), to: now };
}
