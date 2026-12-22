import type { LogFields, Logger, LogLevel } from "@livespec/contracts";

export * from "./testing/builders.ts";
export { InMemoryDocsRepository } from "./store/in-memory-repository.ts";
export { fixedSpecConcurrency } from "../src/ports.ts";

export type LogRecord = { level: LogLevel; msg: string; fields: LogFields };

/** A `Logger` that collects every line, including those of children. */
export function recordingLogger(): { logger: Logger; records: LogRecord[] } {
  const records: LogRecord[] = [];
  const make = (base: LogFields): Logger => {
    const write = (level: LogLevel) => (msg: string, fields?: LogFields) => {
      records.push({ level, msg, fields: { ...base, ...fields } });
    };
    return {
      debug: write("debug"),
      info: write("info"),
      warn: write("warn"),
      error: write("error"),
      child: (fields) => make({ ...base, ...fields }),
    };
  };
  return { logger: make({}), records };
}
