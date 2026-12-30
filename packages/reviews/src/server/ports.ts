import type {
  Async,
  ChangeId,
  DomainEvent,
  FindingId,
  ProjectId,
  RequestId,
  ReviewId,
  SessionId,
  ShapingId,
} from "@livespec/contracts";
import type { OutboxTables, TransactResult, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ChangeFact } from "../domain/change-fact.ts";
import type { DecisionAnswer } from "../domain/decision.ts";
import type { DecisionOption, Finding } from "../domain/finding.ts";
import type { UnitFileSet } from "../domain/route.ts";
import type { Round, RoundBudget, SubjectKey } from "../domain/round.ts";
import type { ReviewsTables } from "../store/schema.ts";

/** Plain API bound to an executor; the service wraps calls in one `transact` unit. */
export type ReviewRepository = {
  getRound(id: ReviewId): Promise<Round | undefined>;
  /** Ordered by opening. */
  roundsOfChange(changeId: ChangeId): Promise<readonly Round[]>;
  /** Same subject (change, phase, unit, persona) across iterations, ordered by number. */
  roundsOfSubject(key: SubjectKey): Promise<readonly Round[]>;
  getFinding(id: FindingId): Promise<Finding | undefined>;
  /** Ordered by submit. */
  findingsOfChange(changeId: ChangeId): Promise<readonly Finding[]>;
  findingsOfRounds(ids: readonly ReviewId[]): Promise<readonly Finding[]>;
  /** Findings of the project closed as `moved-to-change`, `new-change` or `needs-shaping`. */
  handedOff(projectId: ProjectId): Promise<readonly Finding[]>;
  /** Findings closed as `moved-to-change` or `new-change` targeting this change. */
  incoming(changeId: ChangeId): Promise<readonly Finding[]>;
  withPendingDecision(): Promise<readonly Finding[]>;
  findingByDecisionRequest(requestId: RequestId): Promise<Finding | undefined>;
  budget(subjectKey: string): Promise<RoundBudget | undefined>;
  saveBudget(subjectKey: string, budget: RoundBudget): Promise<void>;
  insertRound(round: Round): Promise<void>;
  updateRound(round: Round): Promise<void>;
  /** Every finding's round must be stored already. */
  insertFindings(findings: readonly Finding[]): Promise<void>;
  updateFinding(finding: Finding): Promise<void>;
  /** Increments from 1 and returns the new version. */
  bumpVersion(changeId: ChangeId): Promise<number>;
  /** 0 when the change has no write yet. */
  version(changeId: ChangeId): Promise<number>;
};

export type ReviewRepositoryFactory = (db: Kysely<ReviewsTables>) => ReviewRepository;

/** What the change module reports; `undefined` for an unknown change. */
export type ChangeFacts = {
  get(id: ChangeId): Promise<ChangeFact | undefined>;
  ofProject(projectId: ProjectId): Promise<readonly ChangeFact[]>;
};

export type ChangeHeads = {
  /** The change branch head sha. */
  head(changeId: ChangeId): Promise<string>;
};

export type UnitFiles = {
  /** Plan order, dropped units excluded. */
  of(changeId: ChangeId): Promise<readonly UnitFileSet[]>;
};

export type FixEvidence = {
  /**
   * A green merged finish receipt of a unit of the change whose unit head is `sha` or a
   * descendant, and `sha` is not an ancestor of `after` (the round's reviewed sha).
   */
  commitVerified(changeId: ChangeId, sha: string, after: string): Promise<boolean>;
  /** Current version of a spec item or plan unit; `undefined` when it does not resolve. */
  refVersion(projectId: ProjectId, ref: string): Promise<number | undefined>;
};

export type ReviewLimits = {
  /** The pinned pack's `loops.review_rounds`, or 3. */
  reviewRounds(changeId: ChangeId): Promise<number>;
};

export type StuckAnswer = "continue" | "not-continue" | "pending";

export type ReviewsUnit = UnitOfWork<OutboxTables & ReviewsTables, DomainEvent>;

/** Opens and withdraws requests in the transaction of the unit it was handed with. */
export type ReviewRequestOpener = {
  /** Idempotent by `key`. Rejects when the request cannot be opened. */
  raiseStuck(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    subject: string;
    rounds: number;
    key: string;
  }): Promise<RequestId>;
  /** Idempotent by `key`. */
  openDecision(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    findingRef: string;
    title: string;
    reason: string;
    consequences: Record<DecisionOption, string>;
    recommended?: DecisionOption;
    key: string;
  }): Async<RequestId, "invalid-request">;
  /** Withdraws an open request with `reason`; does nothing for a closed or unknown one. */
  withdrawDecision(id: RequestId, reason: string): Promise<void>;
};

export type ReviewRequests = {
  /**
   * Runs `work` in one transaction that holds both the reviews and the requests; `open` writes
   * through it. `work` must read and write only through `unit`, and must open or withdraw a
   * request only after every check has passed: a returned refusal still commits. A throw rolls
   * back both. The caller publishes the returned events.
   */
  transact<T>(
    work: (unit: ReviewsUnit, open: ReviewRequestOpener) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>>;
  /** A withdrawn request answers `not-continue`. */
  stuckAnswer(changeId: ChangeId, id: RequestId): Promise<StuckAnswer>;
};

export type { DecisionAnswer };

export type FindingDecisions = {
  /** Only answered or withdrawn ids are in the map. */
  answered(ids: readonly RequestId[]): Promise<Map<RequestId, DecisionAnswer>>;
};

export type FollowUpWork = {
  /** Idempotent by `key`. */
  createChange(req: {
    projectId: ProjectId;
    name: string;
    priority: string;
    dependsOn?: ChangeId;
    followUpOf?: ChangeId;
    summary: string;
    references: string[];
    key: string;
  }): Async<ChangeId, "unavailable" | "invalid">;
  /** Idempotent by `key`. */
  openShaping(req: {
    projectId: ProjectId;
    title: string;
    ref: string;
    content: string;
    key: string;
  }): Async<ShapingId, "unavailable" | "invalid">;
};

export type ShapingFact = { id: ShapingId; title: string; status: string; changeIds: ChangeId[] };

export type ShapingFacts = {
  ofProject(projectId: ProjectId): Promise<readonly ShapingFact[]>;
};

/** What the current main session of a change holds, or has on its way from an earlier one. */
export type HeldHandoffs = {
  session: SessionId;
  /** The text of the session's context Input; absent while it has none. */
  context?: string;
  /** The findings whose handoff Input the session holds. */
  handoffs: ReadonlySet<FindingId>;
};

export type HandoffInputs = {
  /** `undefined` when the change has no main session. */
  held(changeId: ChangeId): Promise<HeldHandoffs | undefined>;
  /** Enqueues a `signal`; idempotent by `key`. */
  enqueue(req: {
    projectId: ProjectId;
    sessionId: SessionId;
    key: string;
    text: string;
  }): Promise<void>;
};
