import { noopLogger } from "@livespec/contracts/fakes";
import type {
  LogFields,
  LogLevel,
  Logger,
  Span,
  SpanAttributes,
  Tracer,
} from "@livespec/contracts";

export type RecordedSpan = { name: string; attributes: Record<string, unknown> };
export type RecordedLog = { level: LogLevel; msg: string; fields: Record<string, unknown> };

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (k, v) => {
          rec.attributes[k] = v;
        },
        recordError: () => {},
      });
    },
  };
}

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: LogLevel) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, fields: { ...fields } });
    };
  const logger: Logger & { logs: RecordedLog[] } = {
    ...noopLogger,
    logs,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}
