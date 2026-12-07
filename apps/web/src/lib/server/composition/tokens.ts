import type { Clock, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { token } from "@livespec/di";
import type { openStore, OutboxTables } from "@livespec/store";
import type { TracePropagator, WebTelemetry } from "@livespec/telemetry";

/** Tables of the app database; modules extend it with their own tables. */
export type AppDatabase = OutboxTables;

/** The app database handle, as returned by `openStore`. */
export type Store = ReturnType<typeof openStore<AppDatabase>>;

export const StoreToken = token<Store>("Store");
export const ClockToken = token<Clock>("Clock");
export const IdGeneratorToken = token<IdGenerator>("IdGenerator");
export const LoggerToken = token<Logger>("Logger");
export const TracerToken = token<Tracer>("Tracer");
export const WebTelemetryToken = token<WebTelemetry>("WebTelemetry");
export const TracePropagatorToken = token<TracePropagator>("TracePropagator");
