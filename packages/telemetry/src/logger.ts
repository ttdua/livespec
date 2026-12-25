import { isRecord, type LogFields, type Logger, type LogLevel } from "@livespec/contracts";
import type { FileLogger } from "@livespec/logging";
import type { SentryApi } from "./sentry-api.ts";
import { scrub } from "./scrub.ts";

function scrubbedFields(fields: LogFields): Record<string, unknown> {
  const scrubbed = scrub(fields);
  return isRecord(scrubbed) ? scrubbed : {};
}

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

/**
 * Writes every entry to the file logger and, when `logs` is on and the entry passes `level`
 * (the file logger's `log.level`), forwards it to Sentry with scrubbed fields. When forwarding
 * starts to fail, one warning goes to the file logger, and again only after an entry was forwarded.
 */
export function createForwardingLogger(
  file: FileLogger,
  api: SentryApi,
  opts: { logs: boolean; level: LogLevel },
): FileLogger {
  let forwardingFails = false;
  const build = (target: Logger, context: LogFields): Logger => {
    const entry = (level: LogLevel) => (msg: string, fields?: LogFields) => {
      target[level](msg, fields);
      if (!opts.logs || RANK[level] < RANK[opts.level]) return;
      try {
        api.log[level](msg, scrubbedFields({ ...context, ...fields }));
        forwardingFails = false;
      } catch (error) {
        if (forwardingFails) return;
        forwardingFails = true;
        file.warn("telemetry log forwarding failed", {
          error: error instanceof Error ? error.name : "unknown",
        });
      }
    };
    return {
      debug: entry("debug"),
      info: entry("info"),
      warn: entry("warn"),
      error: entry("error"),
      child: (fields) => build(target.child(fields), { ...context, ...fields }),
    };
  };
  return { ...build(file, {}), close: () => file.close() };
}
