import type {
  BuildMode,
  CapabilityTag,
  ChangeId,
  Difficulty,
  Effort,
  FindingId,
  ModelRef,
  ModelTier,
  PhaseKind,
  ProjectId,
  ReviewId,
  SessionId,
  UnitId,
  UnitStatus,
} from "@livespec/contracts";
import type { ReviewSubject } from "./review-dispatch.ts";

/** What the loop reads of a change. */
export type LoopChange = {
  readonly id: ChangeId;
  readonly projectId: ProjectId;
  readonly name: string;
  readonly stage: "not-started" | "started" | "closed";
  readonly paused: boolean;
  readonly phase?: { readonly id: string; readonly kind: PhaseKind; readonly iteration: number };
  readonly lastInterruptAt?: Date;
  readonly mainSession?: SessionId;
};

/** One run of `Verify`. */
export type LoopRun = {
  readonly outcome: "green" | "red" | "cannot-run";
  readonly reason?: string;
  readonly outputTail: string;
};

/** A start or finish receipt of a unit. */
export type LoopReceipt = {
  readonly seq: number;
  readonly kind: "start" | "finish";
  readonly digest: string;
  readonly sha: string;
  readonly round?: number;
  readonly outcome: "green" | "red";
  readonly run: LoopRun;
  readonly merge?: { readonly sha: string } | { readonly conflict: readonly string[] };
  readonly changeRun?: LoopRun;
  readonly sessionId?: SessionId;
};

/** A unit with its derived status and its receipts in `seq` order. */
export type LoopUnit = {
  readonly id: UnitId;
  readonly name: string;
  readonly position: number;
  readonly digest: string;
  readonly dropped: boolean;
  readonly buildMode: BuildMode;
  readonly difficulty: Difficulty;
  readonly tags: readonly CapabilityTag[];
  readonly files: readonly string[];
  readonly verify: string;
  readonly requirements: readonly {
    readonly name: string;
    readonly text: string;
    readonly scenarios: readonly { readonly name: string; readonly text: string }[];
  }[];
  readonly status: UnitStatus;
  readonly depsDone: boolean;
  readonly roundsUsed: number;
  readonly budget: number;
  readonly budgetFrom: number;
  readonly receipts: readonly LoopReceipt[];
};

/** What a verifier found; `unclear` when it could not check the finding. */
export type LoopVerdict = "confirmed" | "refuted" | "unclear";

export type LoopFinding = {
  readonly id: FindingId;
  readonly title: string;
  readonly severity: string;
  readonly location: string;
  readonly evidence: string;
  readonly fix: string;
  /** The unit the finding reopens. */
  readonly unitId?: UnitId;
  readonly open: boolean;
  readonly disposition?: string;
  readonly verdicts: readonly {
    readonly sessionId: SessionId;
    readonly verdict: LoopVerdict;
  }[];
};

/** A review round with its findings. */
export type LoopRound = {
  readonly id: ReviewId;
  /** The phase the round was opened in, the same for every iteration of it. */
  readonly phaseId: string;
  readonly subject: ReviewSubject;
  readonly persona?: string;
  readonly number: number;
  readonly reviewerSession: SessionId;
  readonly headSha: string;
  readonly state: "open" | "completed" | "cancelled";
  readonly findings: readonly LoopFinding[];
};

export type LoopSessionState =
  "pending" | "starting" | "idle" | "running" | "resting" | "closed" | "failed";

/** The model and effort a new session is fixed to. */
export type LoopPin = { readonly model?: ModelRef; readonly effort: Effort };

export type LoopSession = {
  readonly id: SessionId;
  readonly state: LoopSessionState;
  readonly model?: ModelRef;
  readonly tier?: ModelTier;
  readonly effort?: Effort;
  readonly endReason?: string;
};
