import type { LogFields, Logger, SpanAttributes, Tracer } from "@livespec/contracts";

export type LogEntry = {
  readonly level: "debug" | "info" | "warn" | "error";
  readonly msg: string;
  readonly fields: LogFields;
};
export type SpanEntry = { readonly name: string; readonly attributes: SpanAttributes };

export function recordingLogger(
  entries: LogEntry[] = [],
  base: LogFields = {},
): Logger & { readonly entries: LogEntry[] } {
  const at =
    (level: LogEntry["level"]) =>
    (msg: string, fields: LogFields = {}) => {
      entries.push({ level, msg, fields: { ...base, ...fields } });
    };
  return {
    entries,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: (fields) => recordingLogger(entries, { ...base, ...fields }),
  };
}

export function recordingTracer(): Tracer & { readonly spans: SpanEntry[] } {
  const spans: SpanEntry[] = [];
  return {
    spans,
    span: (name, fn, attributes = {}) => {
      spans.push({ name, attributes });
      return fn({
        setAttribute: (k, v) => void spans.push({ name, attributes: { [k]: v } }),
        recordError: () => {},
      });
    },
  };
}
