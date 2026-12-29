import type {
  Async,
  ChangeId,
  ModelRef,
  PhaseKind,
  ProjectId,
  ReviewId,
  SessionId,
  UnitId,
  WorkBrief,
} from "@livespec/contracts";
import type { ReviewerPersona, Work } from "@livespec/decider";
import type { PhaseContext } from "@livespec/prompts";
import type { Attempt } from "../domain/attempt.ts";
import type { Build } from "../domain/build.ts";
import type {
  LoopChange,
  LoopPin,
  LoopReceipt,
  LoopRound,
  LoopSession,
  LoopUnit,
} from "../domain/facts.ts";
import type { ReviewDispatch, ReviewSubject } from "../domain/review-dispatch.ts";

export type LoopRole = "implementer" | "reviewer" | "verifier";

export type LoopChanges = {
  get(id: ChangeId): Promise<LoopChange | undefined>;
};

export type LoopUnits = {
  ofChange(id: ChangeId): Promise<readonly LoopUnit[]>;
  /** The refusal keeps the units code and message. */
  start(unitId: UnitId, o: { readonly signal: AbortSignal }): Async<LoopReceipt, string>;
  /** The refusal keeps the units code and message. */
  finish(
    unitId: UnitId,
    o: { readonly sessionId?: SessionId; readonly signal: AbortSignal },
  ): Async<LoopReceipt, string>;
  /** The unit's worktree, opened when it is missing. */
  worktree(
    changeId: ChangeId,
    unitName: string,
  ): Async<{ readonly path: string; readonly clean: boolean }, "workspace-failed">;
};

export type LoopReviews = {
  /** In opening order. */
  ofChange(id: ChangeId): Promise<readonly LoopRound[]>;
  openRound(r: {
    readonly changeId: ChangeId;
    readonly subject: ReviewSubject;
    readonly persona?: string;
    readonly reviewerSession: SessionId;
  }): Async<LoopRound, string>;
  /** A round that is not open is done. */
  cancelRound(id: ReviewId, reason: string): Promise<void>;
};

export type LoopOpenRequest = {
  readonly id: SessionId;
  readonly taskId: string;
  readonly projectId: ProjectId;
  readonly changeId: ChangeId;
  readonly role: LoopRole;
  readonly cwd: string;
  /** The session whose role, unread notes and answers the new one takes over. */
  readonly follows?: SessionId;
  readonly work: Work;
  readonly brief: WorkBrief;
  readonly phaseKind: PhaseKind;
  readonly pack?: { readonly versionId: string; readonly phaseId: string };
  readonly unitId?: UnitId;
  readonly attempt?: number;
  readonly triedModels?: readonly ModelRef[];
  readonly pin?: LoopPin;
};

export type LoopInput = {
  readonly projectId: ProjectId;
  readonly class: "instruction" | "signal" | "notice";
  readonly text: string;
  readonly key: string;
};

/**
 * The agent sessions of the pool. `taskOf` and `ofTask` read stored facts and must not wait for
 * the session's serial chain: the handler of `session.ended` awaits them from inside it.
 * `isQuiet`, `rest`, `reattach` and `setFixRoundEffort` must end, by resolving or rejecting, once
 * the loop is disposed, even while the session's chain is held: disposing waits for them.
 */
export type LoopSessions = {
  /** Oldest first. */
  ofTask(changeId: ChangeId, taskId: string): Promise<readonly LoopSession[]>;
  taskOf(s: SessionId): Promise<string | undefined>;
  mainModel(changeId: ChangeId): Promise<ModelRef | undefined>;
  /** Idempotent by `r.id`; `work-closed` when the change has closed. */
  open(r: LoopOpenRequest): Async<SessionId, string>;
  /**
   * Idempotent by `i.key`; `signal` and `instruction` wake an idle session. Returns once the
   * Input is stored, without waiting for the agent.
   */
  enqueue(s: SessionId, i: LoopInput): Async<void, string>;
  close(s: SessionId): Promise<void>;
  rest(s: SessionId): Promise<"done" | "busy">;
  reattach(s: SessionId): Async<void, string>;
  /** `session-busy` while the session runs a turn or waits for its launch. */
  setFixRoundEffort(s: SessionId, fixRound: number): Async<void, string>;
  /** Not pending, starting or running, and no queued Input that wakes. */
  isQuiet(s: SessionId): Promise<boolean>;
  /** Resolves when the pool's recovery has ended. */
  recovered(): Promise<void>;
};

/** Every method throws on failure. */
export type LoopGit = {
  changeWorktree(changeId: ChangeId): Promise<string>;
  /** The commit checked out in the change worktree. */
  head(changeId: ChangeId): Promise<string>;
  /** Merge base of `head` and the integration branch. */
  reviewBase(changeId: ChangeId, head: string): Promise<string>;
  diffStat(
    changeId: ChangeId,
    from: string,
    to: string,
  ): Promise<{ readonly files: number; readonly lines: number }>;
};

export type LoopPack = {
  context(
    changeId: ChangeId,
    role: LoopRole,
    persona?: ReviewerPersona,
  ): Promise<PhaseContext | undefined>;
  pin(
    changeId: ChangeId,
  ): Promise<{ readonly versionId: string; readonly phaseId: string } | undefined>;
};

/** Build, attempt and review dispatch storage over the outer store or a unit's transaction. */
export type FixLoopRepository = {
  build(unitId: UnitId): Promise<Build | undefined>;
  /** The build of the unit that has an attempt with this task. */
  buildByTask(taskId: string): Promise<Build | undefined>;
  buildsOfChange(changeId: ChangeId): Promise<readonly Build[]>;
  unsettledBuilds(): Promise<readonly Build[]>;
  putBuild(b: Build): Promise<void>;
  /** By budget, round and opening time. */
  attemptsOfUnit(unitId: UnitId): Promise<readonly Attempt[]>;
  /** By unit id, budget, round and opening time. */
  attemptsOfChange(changeId: ChangeId): Promise<readonly Attempt[]>;
  /** Writing an attempt without a report keeps the stored report. */
  putAttempt(a: Attempt): Promise<void>;
  review(sessionId: SessionId): Promise<ReviewDispatch | undefined>;
  reviewByTask(taskId: string): Promise<ReviewDispatch | undefined>;
  /** Opening or running, in opening order. */
  activeReviews(): Promise<readonly ReviewDispatch[]>;
  putReview(d: ReviewDispatch): Promise<void>;
};
