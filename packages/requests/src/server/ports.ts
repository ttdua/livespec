import type {
  Async,
  ChangeId,
  DomainError,
  DomainEvent,
  ProjectId,
  RequestId,
  RequestKind,
  SessionId,
  ShapingId,
  UnitId,
} from "@livespec/contracts";
import type { Reference } from "@livespec/references";
import type { OutboxTables, TransactResult, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { RequestTrigger } from "../domain/decision.ts";
import type {
  EvidenceResolution,
  FindingsReport,
  InlineComment,
  Request,
  RequestRound,
  ThreadMessage,
} from "../domain/request.ts";
import type { RequestsTables } from "../store/schema.ts";

/** A unit of work over the requests tables, also when a caller of another package opened it. */
export type RequestUnit = UnitOfWork<OutboxTables & RequestsTables, DomainEvent>;

export type ItemRef =
  | Readonly<{ kind: "change"; changeId: ChangeId }>
  | Readonly<{ kind: "unit"; changeId: ChangeId; unitId: UnitId }>
  | Readonly<{ kind: "shaping"; shapingId: ShapingId }>;

/** Plain API bound to an executor; the service wraps calls in one `transact` unit. */
export type RequestRepository = {
  get(id: RequestId): Promise<Request | undefined>;
  byKey(projectId: ProjectId, key: string): Promise<Request | undefined>;
  /** The request of the change stored with that idempotency key. */
  byChangeKey(changeId: ChangeId, key: string): Promise<Request | undefined>;
  /** The open gate request of `kind` with that origin. */
  openGate(
    kind: RequestKind,
    changeId: ChangeId,
    phaseId: string,
    iteration: number,
  ): Promise<Request | undefined>;
  /** Every request of a gate kind with that origin, in every state. */
  gates(changeId: ChangeId, phaseId: string, iteration: number): Promise<readonly Request[]>;
  /** Rejects on a duplicate id or key. */
  insert(request: Request, firstRound: RequestRound, key?: string): Promise<void>;
  /** Writes `request` (its own `version` is the new one) if the stored version is `expectedVersion`. */
  save(request: Request, expectedVersion: number): Promise<boolean>;
  /** Inserts or replaces the round by number. */
  putRound(id: RequestId, round: RequestRound): Promise<void>;
  rounds(id: RequestId): Promise<readonly RequestRound[]>;
  /** Assigns seq = max + 1 for the request. */
  appendMessage(id: RequestId, message: Omit<ThreadMessage, "seq">): Promise<ThreadMessage>;
  thread(id: RequestId): Promise<readonly ThreadMessage[]>;
  /** Open and not awaiting revision, oldest first. */
  listWaiting(projectId: ProjectId): Promise<readonly Request[]>;
  /** Every state, oldest first; a change ref includes its unit requests. */
  listByItem(projectId: ProjectId, ref: ItemRef): Promise<readonly Request[]>;
  openByChange(changeId: ChangeId): Promise<readonly Request[]>;
  /** Open, not awaiting revision, blocking. */
  openBlocking(projectId: ProjectId): Promise<readonly Request[]>;
};

export type RequestRepositoryFactory = (db: Kysely<RequestsTables>) => RequestRepository;

export type EvidenceResolver = {
  /** One resolution per reference, in input order. */
  resolveMany(
    projectId: ProjectId,
    refs: readonly Reference[],
  ): Promise<readonly EvidenceResolution[]>;
  /**
   * Fetches what resolving `refs` needs and is not stored yet. Returns the references that could
   * not be checked.
   */
  load(projectId: ProjectId, refs: readonly Reference[]): Promise<readonly Reference[]>;
};

export type DefineGateConditions = {
  /** Why the content of the change's Define gate can no longer be asked for, if it cannot. */
  refusal(query: {
    projectId: ProjectId;
    changeId: ChangeId;
  }): Promise<DomainError<string> | undefined>;
};

export type ReviewFindings = {
  ofPhase(query: {
    changeId: ChangeId;
    phaseId: string;
    iteration: number;
    review: "spec" | "plan";
  }): Promise<FindingsReport>;
};

export type RequestInputs = {
  enqueue(req: {
    projectId: ProjectId;
    sessionId: SessionId;
    class: "answer" | "instruction";
    key: string;
    text: string;
    trigger?: RequestTrigger;
  }): Async<void, "invalid-input" | "session-not-found">;
};

/** Who answers for the session that asked a request. */
export type AskerSessions = {
  /**
   * The session that holds the role of `asker` now, in whatever state it is; an unknown session
   * holds its own role.
   */
  holderOf(asker: SessionId): Promise<SessionId>;
};

export type MainSessionOf = {
  /** The main session the change has now, in whatever state it is; `undefined` for a closed change. */
  of(changeId: ChangeId): Promise<SessionId | undefined>;
  /** The session the Shaping has now, in whatever state it is; `undefined` for a closed Shaping. */
  ofShaping(shapingId: ShapingId): Promise<SessionId | undefined>;
};

/** How a Shaping took an approval. `names-changed`: a change can no longer get the name shown. */
export type ReviewApproval =
  | Readonly<{ kind: "approved" }>
  | Readonly<{ kind: "names-changed" }>
  | Readonly<{ kind: "refused"; error: DomainError<string> }>;

/**
 * The Shapings bound to one open transaction. A decision acts as the user and records its events
 * on the transaction's unit. A refused decision may already have written.
 */
export type ReviewedShaping = {
  /** The current reference version; `undefined` for an unknown Shaping. */
  version(id: ShapingId): Promise<number | undefined>;
  /** `proposal` is the reviewed proposal of the answer, unread. */
  approve(req: {
    shapingId: ShapingId;
    requestId: RequestId;
    notes: string;
    comments: readonly InlineComment[];
    proposal?: unknown;
  }): Promise<ReviewApproval>;
  requestChanges(req: {
    shapingId: ShapingId;
    requestId: RequestId;
    note: string;
  }): Async<void, string>;
};

/** Decides a Shaping in the transaction that stores the answer to its review. */
export type ReviewedShapings = {
  /**
   * Opens one transaction and runs `work` in it. `work` must throw to roll back a refused
   * decision: returning normally commits whatever was written. It may read and write only through
   * `unit` and `shaping`. The caller publishes the returned events.
   */
  transact<T>(
    work: (unit: RequestUnit, shaping: ReviewedShaping) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>>;
};

/**
 * A Plan gate approval that was checked: why it cannot be approved, or the lines its edits add to
 * the answer and the write that applies them at the time of the answer.
 */
export type PreparedPlanApproval =
  | Readonly<{ refusal: DomainError<string> }>
  | Readonly<{ changes: readonly string[]; apply(at: Date): Promise<void> }>;

export type PlanApprovals = {
  /** Checks the plan of a Plan gate and the unread `edits` of its approval. Writes nothing. */
  prepare(query: {
    projectId: ProjectId;
    changeId: ChangeId;
    phaseId: string;
    iteration: number;
    edits: unknown;
  }): Promise<PreparedPlanApproval>;
};

/** The ports an answer is checked with, bound to the transaction that stores it. */
export type AnswerChecks = Readonly<{
  evidence: Pick<EvidenceResolver, "resolveMany">;
  findings: ReviewFindings;
  conditions: DefineGateConditions;
  plans: PlanApprovals;
}>;

/** Checks and stores an answer to any request but a Shaping review. */
export type AnswerUnits = {
  /**
   * Opens one transaction and runs `work` in it; it may read and write only through `unit` and
   * `checks`. The caller publishes the returned events.
   */
  transact<T>(
    work: (unit: RequestUnit, checks: AnswerChecks) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>>;
};

export type AnswerDrafts = { clear(key: string): Promise<void> };
