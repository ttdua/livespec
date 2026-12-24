/** The class name of a thrown value; the only part of a failure that is logged. */
export const errorName = (error: unknown): string =>
  error instanceof Error ? error.constructor.name : typeof error;
