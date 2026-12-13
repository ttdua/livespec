import type { SessionPoolDeps } from "./deps.ts";
import type { ActivityPublisher, SessionEvents } from "./events.ts";
import type { LaunchDecisions } from "./launch-decisions.ts";
import type { LiveSessions } from "./live-sessions.ts";
import type { Scheduler } from "./scheduler.ts";
import type { SessionSerial } from "./serial.ts";

/** What every unit of the pool shares; built once by the facade. */
export type PoolCore = {
  readonly deps: SessionPoolDeps;
  readonly live: LiveSessions;
  readonly serial: SessionSerial;
  readonly scheduler: Scheduler;
  readonly decisions: LaunchDecisions;
  readonly activity: ActivityPublisher;
  readonly events: SessionEvents;
  readonly flags: { disposed: boolean };
  /** Runs the scheduler without waiting; a failure is logged. */
  kick(): void;
};
