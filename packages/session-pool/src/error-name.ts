/** The class name of a thrown value: the only part of an error that is safe to log (messages may carry secrets). */
export const errorName = (error: unknown): string =>
  error instanceof Error ? error.name : "unknown";
