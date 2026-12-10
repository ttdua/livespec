import type { LogLevel, SpanAttributes } from "@livespec/contracts";

export type TraceData = { "sentry-trace"?: string; baggage?: string };

export type SentrySpan = {
  setAttribute(key: string, value: string | number | boolean): void;
  setStatus(status: { code: 1 | 2; message?: string }): void;
};

/** A span the caller ends itself; used for work that outlives the function that started it. */
export type ManualSpan = SentrySpan & { end(): void };

/** The subset of the Sentry SDK the adapters use; tests run against a recording fake. */
export type SentryApi = {
  startSpan<T>(
    options: { name: string; op?: string; attributes?: SpanAttributes },
    fn: (span: SentrySpan) => T,
  ): T;
  /** Starts a span that stays open until `end()`; `parent` defaults to the active span. */
  startSpanManual(
    options: { name: string; op?: string; attributes?: SpanAttributes },
    parent?: ManualSpan,
  ): ManualSpan;
  getActiveSpan(): ManualSpan | undefined;
  /** Runs `fn` with `span` active, so events captured inside belong to its trace. */
  withActiveSpan<T>(span: ManualSpan, fn: () => T): T;
  captureException(error: unknown): void;
  continueTrace<T>(headers: { sentryTrace?: string; baggage?: string }, fn: () => T): T;
  getTraceData(): TraceData;
  log: Record<LogLevel, (message: string, attributes?: Record<string, unknown>) => void>;
  close(timeoutMs: number): Promise<boolean>;
};
