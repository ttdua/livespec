/** The waits before the first, second and third retry of work that threw, in milliseconds. */
export const RETRY_DELAYS_MS = [1000, 5000, 30_000] as const;

/** The wait between retries that are not given up, in milliseconds. */
export const LONGEST_DELAY_MS = RETRY_DELAYS_MS[2];
