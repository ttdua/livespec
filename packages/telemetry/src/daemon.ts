import type { Tracer } from "@livespec/contracts";
import type * as SentryBun from "@sentry/bun";
import { daemonInitOptions } from "./init-options.ts";
import { createPropagator, type TracePropagator } from "./propagator.ts";
import { scrub, scrubLog } from "./scrub.ts";
import type { SentryApi } from "./sentry-api.ts";
import type { TelemetrySettings } from "./settings.ts";
import { createSentryTracer } from "./tracer.ts";
import { createWebTelemetry, type WebTelemetry } from "./web.ts";

/** The subset of `@sentry/bun` the daemon uses. */
export type SentryBunModule = Pick<
  typeof SentryBun,
  | "init"
  | "startSpan"
  | "startSpanManual"
  | "getActiveSpan"
  | "withActiveSpan"
  | "captureException"
  | "continueTrace"
  | "getTraceData"
  | "logger"
  | "close"
>;

export type DaemonTelemetry = {
  api: SentryApi;
  tracer: Tracer;
  web: WebTelemetry;
  propagator: TracePropagator;
  close(): Promise<void>;
};

const FLUSH_TIMEOUT_MS = 2000;
/** Name of the SDK's built-in Bun.serve integration (`INTEGRATION_NAME` in @sentry/bun). */
const BUN_SERVER_INTEGRATION = "BunServer";

/** Adapts the real SDK module to the narrow `SentryApi`. */
export function sentryApiFrom(sentry: SentryBunModule): SentryApi {
  return {
    startSpan: (options, fn) => sentry.startSpan(options, fn),
    // The callback form is the only one that takes a parent; the span is returned and ended by the caller.
    startSpanManual: (options, parent) =>
      sentry.startSpanManual(
        parent === undefined ? options : { ...options, parentSpan: parent as SentryBun.Span },
        (span) => span,
      ),
    getActiveSpan: () => sentry.getActiveSpan(),
    withActiveSpan: (span, fn) => sentry.withActiveSpan(span as SentryBun.Span, fn),
    captureException: (error) => void sentry.captureException(error),
    continueTrace: (headers, fn) =>
      sentry.continueTrace({ sentryTrace: headers.sentryTrace, baggage: headers.baggage }, fn),
    getTraceData: () => sentry.getTraceData(),
    log: {
      debug: (message, attributes) => sentry.logger.debug(message, attributes),
      info: (message, attributes) => sentry.logger.info(message, attributes),
      warn: (message, attributes) => sentry.logger.warn(message, attributes),
      error: (message, attributes) => sentry.logger.error(message, attributes),
    },
    close: (timeoutMs) => sentry.close(timeoutMs),
  };
}

export async function startDaemonTelemetry(
  settings: TelemetrySettings,
  deps: { load?: () => Promise<SentryBunModule> } = {},
): Promise<DaemonTelemetry> {
  const sentry = await (deps.load ?? (() => import("@sentry/bun")))();
  sentry.init({
    ...daemonInitOptions(settings, { scrub, scrubLog }),
    integrations: (defaults) => defaults.filter((i) => i.name !== BUN_SERVER_INTEGRATION),
  });
  const api = sentryApiFrom(sentry);
  return {
    api,
    tracer: createSentryTracer(api),
    web: createWebTelemetry(api, settings),
    propagator: createPropagator(api),
    close: async () => {
      await api.close(FLUSH_TIMEOUT_MS).catch(() => undefined);
    },
  };
}
