import type { Clock, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { createRegistry, value, type Scope } from "@livespec/di";
import {
  noopPropagator,
  noopWebTelemetry,
  type DaemonTelemetry,
  type TracePropagator,
  type WebTelemetry,
} from "@livespec/telemetry";
import {
  ClockToken,
  IdGeneratorToken,
  LoggerToken,
  StoreToken,
  TracePropagatorToken,
  TracerToken,
  WebTelemetryToken,
  type Store,
} from "./tokens.ts";

export interface AppAdapters {
  store: Store;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger & { close?(): void };
  tracer: Tracer;
  /** Absent → no-op web telemetry and propagator; present → its `tracer` replaces `tracer`. */
  telemetry?: DaemonTelemetry;
}

/**
 * Binds the adapters. Disposal runs in reverse binding order: the store is bound first so it is
 * disposed last, and telemetry right after it so it flushes after every adapter that logs or traces.
 */
export function wireApp(a: AppAdapters): Scope {
  const t = a.telemetry;
  return createRegistry()
    .bind(StoreToken, value(a.store, { dispose: (db) => db.destroy() }))
    .bind(
      WebTelemetryToken,
      value<WebTelemetry>(t?.web ?? noopWebTelemetry, { dispose: () => t?.close() }),
    )
    .bind(TracePropagatorToken, value<TracePropagator>(t?.propagator ?? noopPropagator))
    .bind(ClockToken, value(a.clock))
    .bind(IdGeneratorToken, value(a.ids))
    .bind(LoggerToken, value<Logger>(a.logger, { dispose: () => a.logger.close?.() }))
    .bind(TracerToken, value(t?.tracer ?? a.tracer))
    .build();
}
