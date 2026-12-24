const RETRY_DELAYS_MS = [1000, 2000, 4000] as const;

/** The wait before trying a failed read again; `undefined` once the retries are used up. */
export const retryDelay = (failures: number): number | undefined => RETRY_DELAYS_MS[failures - 1];
