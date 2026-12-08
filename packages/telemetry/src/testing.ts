import { AsyncLocalStorage } from "node:async_hooks";
import type { SentryApi, SentrySpan, TraceData } from "./sentry-api.ts";

export type RecordedSpan = {
  name: string;
  op: string | undefined;
  traceId: string;
  spanId: string;
  parentId: string | undefined;
  attributes: Record<string, string | number | boolean>;
  status: { code: 1 | 2; message?: string } | undefined;
};
export type RecordedEvent = {
  error: unknown;
  traceId: string | undefined;
  spanId: string | undefined;
};
export type RecordedLog = {
  level: string;
  message: string;
  attributes: Record<string, unknown> | undefined;
  traceId: string | undefined;
};
export type RecordingSentry = SentryApi & {
  spans: RecordedSpan[];
  events: RecordedEvent[];
  logs: RecordedLog[];
};

type Context = { traceId: string; spanId: string | undefined };

const SENTRY_TRACE = /^([0-9a-f]{32})-([0-9a-f]{16})(?:-[01])?$/;
const hex = (n: number, width: number): string => n.toString(16).padStart(width, "0");

/** In-memory `SentryApi` with deterministic ids and an async-aware span stack. */
export function createRecordingSentry(): RecordingSentry {
  const als = new AsyncLocalStorage<Context>();
  let traces = 0;
  let spanCount = 0;
  const spans: RecordedSpan[] = [];
  const events: RecordedEvent[] = [];
  const logs: RecordedLog[] = [];
  const newTraceId = () => hex(++traces, 32);

  const api: RecordingSentry = {
    spans,
    events,
    logs,
    startSpan(options, fn) {
      const parent = als.getStore();
      const traceId = parent?.traceId ?? newTraceId();
      const spanId = hex(++spanCount, 16);
      const record: RecordedSpan = {
        name: options.name,
        op: options.op,
        traceId,
        spanId,
        parentId: parent?.spanId,
        attributes: { ...options.attributes },
        status: undefined,
      };
      spans.push(record);
      const span: SentrySpan = {
        setAttribute: (key, value) => {
          record.attributes[key] = value;
        },
        setStatus: (status) => {
          record.status = status;
        },
      };
      return als.run({ traceId, spanId }, () => fn(span));
    },
    captureException(error) {
      const ctx = als.getStore();
      events.push({ error, traceId: ctx?.traceId, spanId: ctx?.spanId });
    },
    continueTrace(headers, fn) {
      const match = SENTRY_TRACE.exec(headers.sentryTrace ?? "");
      const ctx: Context = match
        ? { traceId: match[1] as string, spanId: match[2] as string }
        : { traceId: newTraceId(), spanId: undefined };
      return als.run(ctx, fn);
    },
    getTraceData(): TraceData {
      const ctx = als.getStore();
      if (ctx === undefined) return {};
      return {
        "sentry-trace": `${ctx.traceId}-${ctx.spanId ?? hex(0, 16)}-1`,
        baggage: `sentry-trace_id=${ctx.traceId}`,
      };
    },
    log: {
      debug: (message, attributes) => record("debug", message, attributes),
      info: (message, attributes) => record("info", message, attributes),
      warn: (message, attributes) => record("warn", message, attributes),
      error: (message, attributes) => record("error", message, attributes),
    },
    close: () => Promise.resolve(true),
  };

  function record(level: string, message: string, attributes?: Record<string, unknown>): void {
    logs.push({ level, message, attributes, traceId: als.getStore()?.traceId });
  }
  return api;
}
