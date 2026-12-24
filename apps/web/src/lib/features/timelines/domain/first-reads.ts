/** A query as far as its first answer goes; a later read of it keeps both. */
export type FirstRead = Readonly<{ ready: boolean; error: unknown }>;

/** Whether each read has arrived or failed once. */
export const firstReadsSettled = (reads: readonly FirstRead[]): boolean =>
  reads.every(({ ready, error }) => ready || error !== undefined);
