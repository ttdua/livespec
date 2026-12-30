import type {
  AgentId,
  Effort,
  ModelRef,
  PhaseKind,
  Priority,
  ProjectId,
  SessionId,
  SessionRole,
  UnitId,
  WorkBrief,
  InputId,
} from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Work } from "@livespec/decider";
import type { ActivityRow, PoolSessionState, SessionSubject } from "../domain/values.ts";
import type { TriggerRef } from "../domain/trigger-ref.ts";
import type { ToolDetail } from "../domain/tool-detail.ts";
import type { TurnRecord } from "../domain/turn-record.ts";
import type { SessionsTables } from "./schema.ts";

export type SessionPack = { readonly versionId: string; readonly phaseId: string };

/** The effort a session must launch with, and the model when that is fixed too. */
export type SessionPin = { readonly model?: ModelRef; readonly effort: Effort };

export type SessionRecord = {
  readonly id: SessionId;
  readonly projectId: ProjectId;
  readonly subject: SessionSubject;
  readonly role: SessionRole;
  /** Set for main and Shaping sessions only. */
  readonly generation: number | null;
  readonly taskId: string;
  /** Names the role within the subject: the role for `main` and `shaping`, else a task id. */
  readonly roleKey: string;
  readonly cwd: string;
  readonly work: Work;
  readonly phaseKind: PhaseKind | null;
  /** The skill pack version and phase the session was opened with. */
  readonly pack: SessionPack | null;
  /** The bounded work brief the session was opened with; absent for older sessions. */
  readonly brief?: WorkBrief;
  /** The unit the session works on. */
  readonly unitId: UnitId | null;
  /** 1 for the first attempt. */
  readonly attempt: number;
  /** Models earlier attempts ran on. */
  readonly triedModels: readonly ModelRef[];
  readonly pin: SessionPin | null;
  /** Record id of the decision that chose model and effort. */
  readonly decisionId: string | null;
  /** The subject's priority; every session of a change carries the same one. */
  readonly priority: Priority;
  /** The change is paused; its launches are held. */
  readonly paused: boolean;
  readonly agentId: AgentId | null;
  readonly model: ModelRef | null;
  readonly effort: Effort | null;
  readonly agentSessionId: string | null;
  readonly state: PoolSessionState;
  readonly warmUntil: Date | null;
  readonly activityVersion: number;
  readonly createdAt: Date;
  readonly endedAt: Date | null;
  readonly endReason: string | null;
  /** Set while the session waits after an interrupt: the highest Input position at that time. */
  readonly holdAfter: number | null;
};

/** A session as opened: `pending`, nothing launched yet. */
export type NewSession = Pick<
  SessionRecord,
  | "id"
  | "projectId"
  | "subject"
  | "role"
  | "generation"
  | "taskId"
  | "cwd"
  | "work"
  | "phaseKind"
  | "pack"
  | "brief"
  | "priority"
  | "paused"
  | "createdAt"
> &
  Partial<
    Pick<SessionRecord, "roleKey" | "unitId" | "attempt" | "triedModels" | "pin" | "holdAfter">
  >;

export type LaunchFacts = {
  readonly agentId: AgentId;
  readonly modelId: string;
  readonly effort: Effort;
  readonly agentSessionId: string;
  readonly decisionId: string | null;
};

export type StatePatch = {
  readonly warmUntil?: Date | null;
  readonly endedAt?: Date;
  readonly endReason?: string;
};

export type TriggerOutcome = "changed" | "kept" | "failed";

export type StoredTrigger = {
  readonly inputId: InputId;
  readonly sessionId: SessionId;
  readonly trigger: TriggerRef;
  readonly outcome: TriggerOutcome | null;
  /** Record id of the effort decision, null when the policy kept without one. */
  readonly decisionId: string | null;
  readonly decidedAt: Date | null;
};

export type SessionRepository = {
  /**
   * A stored id, or a repeated `(subject, role, generation)` key with a generation, returns the
   * stored row, `added` false.
   */
  insert(s: NewSession): Promise<{ session: SessionRecord; added: boolean }>;
  findByKey(
    subject: SessionSubject,
    role: SessionRole,
    generation: number,
  ): Promise<SessionRecord | undefined>;
  find(id: SessionId): Promise<SessionRecord | undefined>;
  setState(id: SessionId, state: PoolSessionState, patch?: StatePatch): Promise<void>;
  setLaunch(id: SessionId, facts: LaunchFacts): Promise<void>;
  setEffort(id: SessionId, effort: Effort): Promise<void>;
  /** Starts the wait after an interrupt at Input position `after`; `null` ends it. */
  setHold(id: SessionId, after: number | null): Promise<void>;
  /** Sets the wait to `previous`, only while it still holds the value `written`; one statement. */
  restoreHold(id: SessionId, written: number, previous: number | null): Promise<void>;
  /** Sets the priority on every session of the subject. */
  setSubjectPriority(subject: SessionSubject, priority: Priority): Promise<void>;
  /** Sets the paused flag on every session of the subject. */
  setSubjectPaused(subject: SessionSubject, paused: boolean): Promise<void>;
  /** Creation order; sessions of the same instant in the order they were inserted. */
  listBySubject(subject: SessionSubject): Promise<readonly SessionRecord[]>;
  /** Sessions in `starting`, `idle` or `running`, creation order. */
  listLive(): Promise<readonly SessionRecord[]>;
  /** Sessions in any of `states`, creation order. */
  listByStates(states: readonly PoolSessionState[]): Promise<readonly SessionRecord[]>;
  /** Inserts the row, or replaces the row with the same `seq`; raises the activity version. Returns it. */
  appendActivity(id: SessionId, row: ActivityRow, detail?: ToolDetail): Promise<number>;
  lastActivity(id: SessionId): Promise<ActivityRow | undefined>;
  /** Rows with `seq` greater than `after`, ascending, at most `limit`. */
  activity(id: SessionId, after: number, limit: number): Promise<readonly ActivityRow[]>;
  /** The newest rows, those before `before` when given, ascending, at most `limit`. */
  latestActivity(
    id: SessionId,
    q: { before?: number; limit: number },
  ): Promise<readonly ActivityRow[]>;
  /** The detail stored with the row `seq`. */
  activityDetail(id: SessionId, seq: number): Promise<ToolDetail | undefined>;
  /**
   * Inserts the turn, or replaces the turn with the same `seq`. Saving a running turn also makes
   * every other running turn of the session `interrupted`, in the same transaction.
   */
  saveTurn(id: SessionId, turn: TurnRecord): Promise<void>;
  /** The turn with the highest `seq`. */
  lastTurn(id: SessionId): Promise<TurnRecord | undefined>;
  /** The latest `limit` turns that have a finished tool call, ascending `seq`. */
  latestTurns(id: SessionId, limit: number): Promise<readonly TurnRecord[]>;
  /** Makes the running turns of the session `interrupted`; their `at` stays. */
  interruptRunningTurns(id: SessionId): Promise<void>;
  /** With `trx`, written in the caller's transaction. */
  saveTrigger(
    t: { inputId: InputId; sessionId: SessionId; trigger: TriggerRef },
    trx?: Kysely<SessionsTables>,
  ): Promise<void>;
  /** Sets the outcome, instant and decision id on every listed Input's trigger. */
  decideTriggers(
    inputIds: readonly InputId[],
    outcome: TriggerOutcome,
    at: Date,
    decisionId: string | null,
  ): Promise<void>;
  /** Gives the triggers of the listed Inputs that have no outcome yet to `to`, in the caller's transaction. */
  moveTriggers(ids: readonly InputId[], to: SessionId, trx: Kysely<SessionsTables>): Promise<void>;
  triggerOf(inputId: InputId): Promise<StoredTrigger | undefined>;
  /** Triggers of the session that are not milestones and have no outcome yet, enqueue order. */
  undecidedTriggers(sessionId: SessionId): Promise<readonly StoredTrigger[]>;
  /** The oldest milestone-kind trigger of the session that has no outcome yet. */
  pendingMilestone(sessionId: SessionId): Promise<StoredTrigger | undefined>;
};
