import type {
  BuildMode,
  CapabilityTag,
  ChangeId,
  Difficulty,
  DocId,
  ProjectId,
  RequestId,
  SessionId,
  UnitId,
  UnitStatus,
  VerifyRunId,
} from "@livespec/contracts";

export type UnitContract = {
  readonly covers: readonly DocId[];
  readonly scenarios: readonly { readonly requirementId: DocId; readonly name: string }[];
  readonly files: readonly string[];
  readonly depends: readonly string[];
  readonly verify: string;
};

export type UnitClassification = {
  readonly difficulty: Difficulty;
  readonly tags: readonly CapabilityTag[];
  readonly buildMode: BuildMode;
  readonly buildModeBy: "main-agent" | "decider" | "rules" | "user";
};

/** Input item of `writePlan`, validated from `unknown`. */
export type PlannedUnit = UnitContract & {
  readonly name: string;
  readonly difficulty: Difficulty;
  readonly tags?: readonly CapabilityTag[];
  readonly buildMode?: BuildMode;
};

export type Unit = {
  readonly id: UnitId;
  readonly changeId: ChangeId;
  readonly name: string;
  /** From 1; rises with every change of the contract, classification or dropped state. */
  readonly version: number;
  readonly position: number;
  readonly contract: UnitContract;
  readonly classification: UnitClassification;
  readonly digest: string;
  readonly lockedDigest?: string;
  readonly dropped: boolean;
  readonly budgetFrom: number;
  readonly stuckRequestId?: RequestId;
};

export type UnitPlan = {
  readonly changeId: ChangeId;
  readonly projectId: ProjectId;
  readonly changeName: string;
  /** The optimistic lock; rises with every committed write. */
  readonly version: number;
  /** From 1; rises when a unit's version rises, a unit is added, the order changes or the base moves. */
  readonly revision: number;
  readonly revisedAt: Date;
  readonly baseSha?: string;
  readonly lock?: { readonly at: Date; readonly phaseId: string; readonly iteration: number };
};

export type VerifyResult = {
  /** Absent when the run never started. */
  readonly runId?: VerifyRunId;
  readonly outcome: "green" | "red" | "cannot-run";
  readonly exitCode?: number | null;
  readonly reason?: string;
  readonly outputTail: string;
};

export type Receipt = {
  readonly unitId: UnitId;
  readonly seq: number;
  readonly kind: "start" | "finish";
  readonly digest: string;
  readonly sha: string;
  readonly run: VerifyResult;
  readonly round?: number;
  readonly outcome: "green" | "red";
  readonly commits?: readonly string[];
  readonly merge?:
    { readonly sha: string; readonly skipped?: true } | { readonly conflict: readonly string[] };
  readonly changeRun?: VerifyResult;
  readonly sessionId?: SessionId;
  readonly actor: "agent" | "application";
  readonly at: Date;
};

export type Amendment = {
  readonly id: string;
  readonly changeId: ChangeId;
  readonly unitName: string;
  readonly op: "edit" | "add" | "drop";
  readonly contract?: UnitContract;
  readonly difficulty?: Difficulty;
  readonly reason: string;
  readonly requestId: RequestId;
  readonly state: "pending" | "applied" | "rejected";
};

export type UnitStatusView = {
  readonly status: UnitStatus;
  readonly reasons: readonly (
    "plan-not-locked" | "dependency-not-done" | "open-findings" | "review-not-clean" | "budget-used"
  )[];
  readonly round: number;
  readonly budget: number;
};

export type UnitsErrorCode =
  | "change-not-found"
  | "not-started"
  | "change-closed"
  | "change-paused"
  | "wrong-phase"
  | "plan-locked"
  | "gate-approved"
  | "plan-not-locked"
  | "invalid-plan"
  | "invalid-amendment"
  | "unit-not-found"
  | "unit-dropped"
  | "unit-done"
  | "unit-running"
  | "unit-not-running"
  | "unit-stuck"
  | "unit-blocked"
  | "dirty-worktree"
  | "no-commits"
  | "missing-trailer"
  | "green-at-start"
  | "verify-cannot-run"
  | "workspace-failed"
  | "unit-changed"
  | "cancelled";

export type PlanIssue = {
  readonly source: "units";
  readonly code:
    | "no-plan"
    | "no-units"
    | "invalid-unit"
    | "coverage-gap"
    | "unclassified"
    | "green-on-base"
    | "base-run-cannot-run"
    | "base-run-pending"
    | "base-run-missing"
    | "too-many-units"
    | "too-many-capabilities"
    | "unit-not-done"
    | "unit-not-merged";
  readonly message: string;
  readonly subject?: string;
};

export type CoverageRow = {
  readonly requirementId: DocId;
  readonly requirement: string;
  readonly scenario: string;
  readonly unitIds: readonly UnitId[];
};

export type ContractIssue = { readonly path: string; readonly message: string };

export type UnitView = Unit &
  UnitStatusView & {
    readonly receipts: readonly Receipt[];
    readonly baseRun: BaseRunView;
    readonly amendment?: Amendment;
  };

/** A base run is a lifecycle: each state carries only its own data. */
export type BaseRunView =
  | { readonly state: "missing" }
  | { readonly state: "running"; readonly runId: VerifyRunId }
  | { readonly state: "finished"; readonly result: VerifyResult };

export type UnitsView = {
  readonly plan: UnitPlan | undefined;
  readonly budget: number;
  readonly units: readonly UnitView[];
  readonly coverage: readonly CoverageRow[];
  readonly gaps: readonly CoverageRow[];
};
