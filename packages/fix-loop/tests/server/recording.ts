import type {
  LogFields,
  Logger,
  Span,
  SpanAttributes,
  TimerHandle,
  Tracer,
} from "@livespec/contracts";
import { ManualTimers, noopLogger } from "@livespec/contracts/fakes";

export type RecordedLog = { level: string; msg: string; fields?: LogFields };
export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };

export function recordingLogger(): Logger & { logs: RecordedLog[] } {
  const logs: RecordedLog[] = [];
  const at =
    (level: string) =>
    (msg: string, fields?: LogFields): void => {
      logs.push({ level, msg, ...(fields === undefined ? {} : { fields }) });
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

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const recorded: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(recorded);
      return fn({
        setAttribute: (key, value) => void (recorded.attributes[key] = value),
        recordError: () => {},
      });
    },
  };
}

/** Manual timers that also keep the delay of every timer armed. */
export function recordingTimers(): ManualTimers & { readonly delays: number[] } {
  const timers = new ManualTimers();
  const delays: number[] = [];
  const arm = timers.setTimeout.bind(timers);
  return Object.assign(timers, {
    delays,
    setTimeout: (fn: () => void, ms: number): TimerHandle => {
      delays.push(ms);
      return arm(fn, ms);
    },
  });
}
