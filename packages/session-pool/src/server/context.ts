import type { SessionId } from "@livespec/contracts";
import type { SessionPoolDeps } from "./deps.ts";
import type { ActivityPublisher, SessionEvents } from "./events.ts";
import type { LaunchDecisions } from "./launch-decisions.ts";
import type { LiveSessions } from "./live-sessions.ts";
import type { PoolListeners } from "./pool-listeners.ts";
import type { Removals } from "./removals.ts";
import type { Scheduler } from "./scheduler.ts";
import type { KeyedSerial, SessionSerial } from "./serial.ts";

/** What every unit of the pool shares; built once by the facade. */
export type PoolCore = {
  readonly deps: SessionPoolDeps;
  readonly live: LiveSessions;
  readonly serial: SessionSerial;
  /** Interrupts of one session, one after the other; apart from `serial`, which an agent can hold. */
  readonly interrupts: SessionSerial;
  /** Subagent stops an interrupt left running; `dispose` waits for them. None of them rejects. */
  readonly stops: Set<Promise<void>>;
  /** Replacements of one role, one after the other, keyed by `roleOf`. */
  readonly replacements: KeyedSerial<string>;
  /** Role takeovers and moves of unread Inputs; `dispose` waits for them. None of them rejects. */
  readonly gathers: Set<Promise<void>>;
  readonly scheduler: Scheduler;
  readonly decisions: LaunchDecisions;
  readonly activity: ActivityPublisher;
  readonly events: SessionEvents;
  readonly listeners: PoolListeners;
  readonly flags: { disposed: boolean };
  /** Sessions with a requested stop that is not done yet. */
  readonly stopping: Set<SessionId>;
  /** Sessions whose agent is being created or resumed. */
  readonly opening: Set<SessionId>;
  /** Sessions this pool has moved to `starting`. */
  readonly launched: Set<SessionId>;
  /** Scratch folders being removed. */
  readonly removals: Removals;
  /** Runs the scheduler without waiting; a failure is logged. */
  kick(): void;
  /** Schedules a delivery to a session without waiting; a failure is logged. */
  deliverSoon(s: SessionId): void;
};
