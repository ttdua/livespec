import type {
  ChangeId,
  ChangeStatus,
  PhaseKind,
  Priority,
  ProjectId,
  ShapingId,
} from "@livespec/contracts";

export type ContextPackage = Readonly<{
  summary: string;
  references: readonly string[];
  notes: readonly string[];
}>;

export type PackPin = Readonly<{ packId: string; versionId: string; number: number }>;

export type FlowPhase = Readonly<{
  id: string;
  kind: PhaseKind;
  gate: "human" | "self" | "escalating";
  checks: readonly string[];
}>;

export type Flow = Readonly<{ phases: readonly FlowPhase[]; changeIterations: number }>;

export type PhasePosition = Readonly<{ phaseId: string; kind: PhaseKind; iteration: number }>;

export type ChangeOutcome = Readonly<{ kind: "merged"; sha: string } | { kind: "abandoned" }>;

export type ChangeState =
  | Readonly<{ stage: "not-started" }>
  | Readonly<{
      stage: "started";
      pin: PackPin;
      phase: PhasePosition;
      paused: boolean;
      /** Whether the change's first main session was opened; the sessions themselves are not stored. */
      mainSessionOpened: boolean;
      startedAt: Date;
      changeIterations: number;
      leftPlan: boolean;
      phaseIterations: Readonly<Record<string, number>>;
    }>
  | Readonly<{
      stage: "closed";
      outcome: ChangeOutcome;
      pin?: PackPin;
      phase?: PhasePosition;
      startedAt?: Date;
      closedAt: Date;
    }>;

export type Change = Readonly<{
  id: ChangeId;
  projectId: ProjectId;
  name: string;
  createdAt: Date;
  priority: Priority;
  dependsOn: readonly ChangeId[];
  followUpOf?: ChangeId;
  shapingId?: ShapingId;
  context: ContextPackage;
  state: ChangeState;
  version: number;
}>;

export const ACTORS = ["user", "agent", "application"] as const;
export type Actor = (typeof ACTORS)[number];

export const STEP_KINDS = [
  "created",
  "context-amended",
  "started",
  "session-opened",
  "session-replaced",
  "phase-entered",
  "phase-returned",
  "dependency-wait",
  "paused",
  "resumed",
  "interrupted",
  "priority-changed",
  "dependencies-changed",
  "stuck-raised",
  "abandoned",
  "merged",
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/**
 * `detail` by step kind: `phase-returned`: the Stuck request id spent to pass the cap
 * (absent otherwise); `dependency-wait`: comma-joined unmerged change ids; `stuck-raised`:
 * the total iteration count; `priority-changed`: the priority.
 */
export type TimelineStep = Readonly<{
  changeId: ChangeId;
  seq: number;
  kind: StepKind;
  at: Date;
  actor: Actor;
  phaseId?: string;
  phaseKind?: PhaseKind;
  iteration?: number;
  reason?: string;
  detail?: string;
}>;

export type ExitIssue = Readonly<{
  source: string;
  code: string;
  message: string;
  subject?: string;
}>;

export type ChangeErrorCode =
  | "invalid-change"
  | "change-not-found"
  | "dependency-not-found"
  | "follow-up-not-found"
  | "follow-up-not-closed"
  | "dependency-cycle"
  | "change-started"
  | "change-closed"
  | "not-started"
  | "change-paused"
  | "actor-not-allowed"
  | "dependencies-not-merged"
  | "no-main-session"
  | "session-unavailable"
  | "last-phase"
  | "phase-incomplete"
  | "invalid-return-target"
  | "stuck-not-allowing"
  | "not-in-ship-phase"
  | "merge-in-progress"
  | "project-not-found"
  | "pack-not-installed";

export type StatusReason = Readonly<{
  code:
    | "open-request"
    | "worker-running"
    | "external-wait"
    | "work-queued"
    | "system-problem"
    | "dependency-not-merged"
    | "dependency-abandoned"
    | "paused"
    | "main-session-missing"
    | "ready"
    | "in-progress";
  detail?: string;
  changeId?: ChangeId;
}>;

export type DerivedStatus = Readonly<{ status: ChangeStatus; reasons: readonly StatusReason[] }>;

export type ScopeState = "before-define-approved" | "define-approved" | "plan-approved" | "closed";
export type RequestClass = "defect" | "clarification" | "correction" | "enhancement";
export type ScopeOutcome = "amend" | "amend-back-to-define" | "new-change" | "ask";
