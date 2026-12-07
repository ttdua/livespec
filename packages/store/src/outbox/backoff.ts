/** Retry delay grows as `baseMs * 2 ** (failures - 1)`, capped at `maxMs`. */
export interface BackoffPolicy {
  readonly baseMs: number;
  readonly maxMs: number;
}

/** Default retry policy: 1 s first delay, capped at 60 s. */
export const DEFAULT_BACKOFF: BackoffPolicy = { baseMs: 1000, maxMs: 60000 };

/** An effect that fails this many times in a row is marked `failed` and reported. */
export const MAX_CONSECUTIVE_FAILURES = 3;

/** Delay before the next attempt after `consecutiveFailures` failures in a row. */
export function backoffDelayMs(consecutiveFailures: number, policy: BackoffPolicy): number {
  return Math.min(policy.baseMs * 2 ** (consecutiveFailures - 1), policy.maxMs);
}
