import type { ChangeId, ProjectId, SessionId, UnitId } from "@livespec/contracts";

/** Finishes of one round that are sent back to the implementer before the build halts. */
export const MAX_SENT_BACK = 3;
/** Lost implementer sessions of one round that are replaced before the build halts. */
export const MAX_REPLACED = 3;

export const STOP_REASONS = [
  "interrupted",
  "phase-left",
  "unit-changed",
  "change-closed",
  "session-closed",
] as const;
/** Why a build was stopped from outside. */
export type StopReason = (typeof STOP_REASONS)[number];

export const STOP_REQUESTS = [...STOP_REASONS, "no-model", "no-sandbox"] as const;
export type StopRequest = (typeof STOP_REQUESTS)[number];

/** A refusal code of the units service. */
export type UnitRefusal = string & {};

export type HaltReason =
  | StopRequest
  | "session-lost"
  | "no-report"
  | "finish-refused"
  | "verify-cannot-run"
  | "internal-error"
  | UnitRefusal;

export type DispatchUnitCode =
  | "change-not-active"
  | "change-paused"
  | "wrong-phase"
  | "unit-not-found"
  | "unit-dropped"
  | "inline-unit"
  | "build-active"
  | "unit-done"
  | "unit-stuck"
  | "unit-blocked";

/** Counts of the current round; all zero or false when a round is entered or dispatched again. */
export type RoundCounters = {
  readonly replaced: number;
  readonly sentBack: number;
  readonly reminded: boolean;
  /** Reminders sent in the round; unlike `reminded`, a note does not reset it. */
  readonly reminders: number;
  readonly asked: boolean;
};

export const NEW_COUNTERS: RoundCounters = {
  replaced: 0,
  sentBack: 0,
  reminded: false,
  reminders: 0,
  asked: false,
};

export type BuildState =
  | {
      readonly kind: "starting";
      readonly round: number;
      readonly counters: RoundCounters;
      readonly stop?: StopRequest;
    }
  | {
      readonly kind: "building";
      readonly round: number;
      readonly counters: RoundCounters;
      /** The reserved id; the running session is the latest one with `taskId`. */
      readonly sessionId: SessionId;
      readonly taskId: string;
      readonly reported: boolean;
      readonly stop?: StopRequest;
    }
  | {
      readonly kind: "finishing";
      readonly round: number;
      readonly counters: RoundCounters;
      readonly sessionId?: SessionId;
      readonly taskId?: string;
      /** `seq` of the start receipt; a finish receipt above it records this finish. */
      readonly startSeq: number;
      readonly stop?: StopRequest;
    }
  | {
      readonly kind: "ended";
      readonly round: number;
      readonly outcome: "green" | "stuck";
      readonly at: Date;
    }
  | {
      readonly kind: "halted";
      readonly round: number;
      readonly reason: HaltReason;
      readonly at: Date;
    };

export type ActiveBuildState = Extract<
  BuildState,
  { readonly kind: "starting" | "building" | "finishing" }
>;

/** The one build of a unit. */
export type Build = {
  readonly unitId: UnitId;
  readonly changeId: ChangeId;
  readonly projectId: ProjectId;
  /** Rises by 1 per dispatch. */
  readonly run: number;
  readonly budgetFrom: number;
  /** Contract digest of the unit at the dispatch. */
  readonly digest: string;
  readonly dispatchedAt: Date;
  readonly state: BuildState;
  /**
   * What still has to happen to the unit's open implementer sessions; `taskId` is the task of
   * the implementer the build used last.
   */
  readonly release?: { readonly taskId: string; readonly how: "close" | "rest" };
  /** False from each dispatch until no implementer session of the unit is left open. */
  readonly settled: boolean;
};

export const unitTaskId = (unitId: UnitId, reserved: SessionId): string =>
  `unit:${unitId}:${reserved}`;
