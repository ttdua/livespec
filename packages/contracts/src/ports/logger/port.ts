/** Log severity, ordered from least to most severe. */
export type LogLevel = "debug" | "info" | "warn" | "error";

/** Structured key/value context attached to a log line. */
export type LogFields = Readonly<Record<string, unknown>>;

/** Structured logger. Adapters: `createFileLogger` (logging package); fake: `noopLogger`. */
export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** Returns a logger that adds `fields` to every line it writes. */
  child(fields: LogFields): Logger;
}
