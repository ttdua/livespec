import type { SentryApi, TraceData } from "./sentry-api.ts";

export type TracePropagator = { inject(): TraceData };

export const noopPropagator: TracePropagator = { inject: () => ({}) };

export function createPropagator(api: SentryApi): TracePropagator {
  return { inject: () => api.getTraceData() };
}
