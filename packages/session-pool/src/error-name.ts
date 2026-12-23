/** The class name of a thrown value: the only part of an error that is safe to log (messages may carry secrets). */
export const errorName = (error: unknown): string =>
  error instanceof Error ? error.name : "unknown";

/** The `code` of a system error, such as `ENOENT`; safe to log. */
export const errorCode = (error: unknown): unknown =>
  error instanceof Error && "code" in error ? error.code : undefined;
