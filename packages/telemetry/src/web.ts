import { isRecord } from "@livespec/contracts";
import { renderPageHead } from "./page-head.ts";
import type { SentryApi } from "./sentry-api.ts";
import type { TelemetrySettings } from "./settings.ts";

export type WebTelemetry = {
  enabled: boolean;
  traceRequest<R>(
    req: { method: string; url: string; headers: Headers },
    routeId: string | null,
    fn: (pageHead: string) => Promise<R>,
    status: (result: R) => number,
  ): Promise<R>;
  /** Runs a remote call in a child span `remote:<file>/<name>`; an unidentified call just runs. */
  nameRemoteCall<R>(
    call: RemoteCall | undefined,
    fn: () => Promise<R>,
    status: (result: R) => number,
  ): Promise<R>;
  /** Spans a live stream from now until it closes, fails or is cancelled. */
  traceStream(
    name: string,
    body: ReadableStream<Uint8Array>,
    isCancel?: (error: unknown) => boolean,
  ): ReadableStream<Uint8Array>;
  captureError(error: unknown, status: number | undefined): void;
};

/** A remote function: the file path under `apps/web` and the exported name. */
export type RemoteCall = { file: string; name: string };

/** Name of the span of a remote call or stream; the argument and the query are never part of it. */
export const remoteSpanName = (call: RemoteCall): string => `remote:${call.file}/${call.name}`;

export const noopWebTelemetry: WebTelemetry = {
  enabled: false,
  traceRequest: (_req, _routeId, fn) => fn(""),
  nameRemoteCall: (_call, fn) => fn(),
  traceStream: (_name, body) => body,
  captureError: () => {},
};

/** Request spans and error capture; the span name uses the route id or the pathname only. */
export function createWebTelemetry(api: SentryApi, settings: TelemetrySettings): WebTelemetry {
  return {
    enabled: true,
    traceRequest(req, routeId, fn, status) {
      const sentryTrace = req.headers.get("sentry-trace");
      const baggage = req.headers.get("baggage");
      const headers = {
        ...(sentryTrace === null ? {} : { sentryTrace }),
        ...(baggage === null ? {} : { baggage }),
      };
      const target = routeId ?? new URL(req.url).pathname;
      return api.continueTrace(headers, () =>
        api.startSpan({ name: `${req.method} ${target}`, op: "http.server" }, async (span) => {
          try {
            const result = await fn(renderPageHead(settings, api.getTraceData()));
            span.setAttribute("http.response.status_code", status(result));
            return result;
          } catch (error) {
            span.setStatus({ code: 2 });
            throw error;
          }
        }),
      );
    },
    nameRemoteCall(call, fn, status) {
      if (call === undefined) return fn();
      return api.startSpan(
        { name: remoteSpanName(call), op: "http.server.remote" },
        async (span) => {
          try {
            const result = await fn();
            const code = status(result);
            span.setAttribute("http.response.status_code", code);
            if (code >= 500) span.setStatus({ code: 2 });
            return result;
          } catch (error) {
            span.setStatus({ code: 2 });
            throw error;
          }
        },
      );
    },
    traceStream(name, body, isCancel = () => false) {
      // The parent is the span active now (the request span); it has ended by the time the stream does.
      const span = api.startSpanManual({ name, op: "http.server.stream" }, api.getActiveSpan());
      const reader = body.getReader();
      let ended = false;
      let cancelled = false;
      const finish = (failure?: { error: unknown }) => {
        if (ended) return;
        ended = true;
        if (failure === undefined) {
          span.setStatus({ code: 1 });
        } else {
          span.setStatus({ code: 2 });
          api.withActiveSpan(span, () => api.captureException(failure.error));
        }
        span.end();
      };
      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (cancelled) return;
            if (done) {
              finish();
              controller.close();
            } else {
              controller.enqueue(value);
            }
          } catch (error) {
            // An abort of the request is a client cancel surfacing as a source error, not a failure.
            if (cancelled) return;
            const aborted = isRecord(error) && error.name === "AbortError";
            finish(aborted || isCancel(error) ? undefined : { error });
            controller.error(error);
          }
        },
        async cancel(reason) {
          cancelled = true;
          finish();
          await reader.cancel(reason);
        },
      });
    },
    captureError(error, status) {
      if (status === undefined || status >= 500) api.captureException(error);
    },
  };
}
