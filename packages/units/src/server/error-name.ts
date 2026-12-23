/** The class name of a thrown value, safe to log: never its message. */
export const errorNameOf = (error: unknown): string =>
  error instanceof Error ? error.constructor.name : typeof error;
