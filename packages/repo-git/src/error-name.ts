/** The name of an error, safe to log; `unknown` for anything that is not an `Error`. */
export const errorName = (error: unknown): string =>
  error instanceof Error ? error.name : "unknown";
