import type {
  AgentId,
  Effort,
  ModelRef,
  PhaseKind,
  Priority,
  ProjectId,
  SessionId,
  SessionRole,
  WorkBrief,
  InputId,
} from "@livespec/contracts";
import type { Work } from "@livespec/decider";
import type { ActivityRow, Milestone, PoolSessionState, SessionSubject } from "../domain/values.ts";

export type SessionPack = { readonly versionId: string; readonly phaseId: string };

export type SessionRecord = {
  readonly id: SessionId;
  readonly projectId: ProjectId;
  readonly subject: SessionSubject;
  readonly role: SessionRole;
  /** Set for main and Shaping sessions only. */
  readonly generation: number | null;
  readonly taskId: string;
  readonly cwd: string;
  readonly work: Work;
  readonly phaseKind: PhaseKind | null;
  /** The skill pack version and phase the session was opened with. */
  readonly pack: SessionPack | null;
  /** The bounded work brief the session was opened with; absent for older sessions. */
  readonly brief?: WorkBrief;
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

export type MilestoneOutcome = "changed" | "kept" | "failed";

export type StoredMilestone = {
  readonly inputId: InputId;
  readonly sessionId: SessionId;
  readonly milestone: Milestone;
  readonly outcome: MilestoneOutcome | null;
  /** Record id of the effort decision, null when the policy kept without one. */
  readonly decisionId: string | null;
  readonly decidedAt: Date | null;
};

export type SessionRepository = {
  /** A repeated `(subject, role, generation)` key with a generation returns the stored row, `added` false. */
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
  /** Sets the priority on every session of the subject. */
  setSubjectPriority(subject: SessionSubject, priority: Priority): Promise<void>;
  /** Sets the paused flag on every session of the subject. */
  setSubjectPaused(subject: SessionSubject, paused: boolean): Promise<void>;
  /** Creation order. */
  listBySubject(subject: SessionSubject): Promise<readonly SessionRecord[]>;
  /** Sessions in `starting`, `idle` or `running`, creation order. */
  listLive(): Promise<readonly SessionRecord[]>;
  /** Sessions in any of `states`, creation order. */
  listByStates(states: readonly PoolSessionState[]): Promise<readonly SessionRecord[]>;
  /** Inserts the row, or replaces the row with the same `seq`; raises the activity version. Returns it. */
  appendActivity(id: SessionId, row: ActivityRow): Promise<number>;
  lastActivity(id: SessionId): Promise<ActivityRow | undefined>;
  /** Rows with `seq` greater than `after`, ascending, at most `limit`. */
  activity(id: SessionId, after: number, limit: number): Promise<readonly ActivityRow[]>;
  saveMilestone(m: { inputId: InputId; sessionId: SessionId; milestone: Milestone }): Promise<void>;
  decideMilestone(
    inputId: InputId,
    outcome: MilestoneOutcome,
    at: Date,
    decisionId: string | null,
  ): Promise<void>;
  milestoneOf(inputId: InputId): Promise<StoredMilestone | undefined>;
  /** The oldest milestone of the session that has no outcome yet. */
  pendingMilestone(sessionId: SessionId): Promise<StoredMilestone | undefined>;
};
