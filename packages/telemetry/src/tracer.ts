import type { Span, SpanAttributes, Tracer } from "@livespec/contracts";
import type { SentryApi } from "./sentry-api.ts";

const ERROR = 2 as const;

const isPromiseLike = (v: unknown): v is PromiseLike<unknown> =>
  typeof v === "object" && v !== null && typeof (v as { then?: unknown }).then === "function";

/** `Tracer` over the Sentry SDK subset; spans end through the SDK's own settle handling. */
export function createSentryTracer(api: SentryApi): Tracer {
  return {
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      return api.startSpan({ name, ...(attributes ? { attributes } : {}) }, (sentrySpan) => {
        const span: Span = {
          setAttribute: (key, value) => sentrySpan.setAttribute(key, value),
          recordError: (error) => api.captureException(error),
        };
        try {
          const result = fn(span);
          if (isPromiseLike(result)) {
            // Side branch only: the original promise is returned untouched.
            result.then(undefined, () => sentrySpan.setStatus({ code: ERROR }));
          }
          return result;
        } catch (error) {
          sentrySpan.setStatus({ code: ERROR });
          throw error;
        }
      });
    },
  };
}
