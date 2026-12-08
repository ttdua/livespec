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
  captureError(error: unknown, status: number | undefined): void;
};

export const noopWebTelemetry: WebTelemetry = {
  enabled: false,
  traceRequest: (_req, _routeId, fn) => fn(""),
  captureError: () => {},
};

/** Request spans and error capture; the span name uses the route id or the pathname only. */
export function createWebTelemetry(api: SentryApi, settings: TelemetrySettings): WebTelemetry {
  return {
    enabled: true,
    traceRequest(req, routeId, fn, status) {
      const headers = {
        sentryTrace: req.headers.get("sentry-trace") ?? undefined,
        baggage: req.headers.get("baggage") ?? undefined,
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
    captureError(error, status) {
      if (status === undefined || status >= 500) api.captureException(error);
    },
  };
}
