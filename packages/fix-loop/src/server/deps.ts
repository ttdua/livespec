import type {
  Clock,
  DomainEvent,
  EventBus,
  IdGenerator,
  Logger,
  SessionId,
  Timers,
  Tracer,
} from "@livespec/contracts";
import type { OutboxTables, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ChangeId } from "@livespec/contracts";
import type { KeyedSerial } from "./keyed-serial.ts";
import type { FixLoopTables } from "../store/schema.ts";
import type {
  LoopChanges,
  LoopGit,
  LoopPack,
  LoopReviews,
  LoopSessions,
  LoopUnits,
} from "./ports.ts";

export type FixLoopDb = OutboxTables & FixLoopTables;

export type FixLoopServiceDeps = {
  readonly db: Kysely<FixLoopDb>;
  readonly changes: LoopChanges;
  readonly units: LoopUnits;
  readonly reviews: LoopReviews;
  readonly sessions: LoopSessions;
  readonly git: LoopGit;
  readonly pack: LoopPack;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
  readonly timers: Timers;
  /** Subscribes to ended agent turns; returns the unsubscribe. */
  turnEnds(f: (s: SessionId) => void): () => void;
  /** Subscribes to launches blocked for lack of a model or sandbox; returns the unsubscribe. */
  launchBlocks(f: (s: SessionId, reason: "no-model" | "no-sandbox") => void): () => void;
};

export type FixLoopUnit = UnitOfWork<FixLoopDb, DomainEvent>;

/** The deps of one running service and what its steps share. */
export type LoopRuntime = FixLoopServiceDeps & {
  /** Aborted when the service is disposed. */
  readonly signal: AbortSignal;
  /** Task Inputs this run has enqueued, by key and session. */
  readonly delivered: Set<string>;
  /** Finishes of one change run one at a time. */
  readonly finishes: KeyedSerial<ChangeId>;
};
