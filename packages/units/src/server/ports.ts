import type {
  Async,
  BuildMode,
  CapabilityTag,
  ChangeId,
  CommitInfo,
  Difficulty,
  DomainEvent,
  ProjectId,
  RequestId,
  SessionId,
  UnitId,
  VerifyRunId,
} from "@livespec/contracts";
import type { OutboxTables, TransactResult, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { BaseReport } from "../domain/base-report.ts";
import type { ChangeInfo, PlanState, SpecFacts } from "../domain/facts.ts";
import type { Amendment, Receipt, Unit, UnitPlan, VerifyResult } from "../domain/unit.ts";
import type { UnitsTables } from "../store/schema.ts";

/** The awaited messages about base runs, one per change. */
export type BaseReportRepository = {
  baseReport(changeId: ChangeId): Promise<BaseReport | undefined>;
  /** Every report not `done`, by change id. */
  openBaseReports(): Promise<readonly (BaseReport & { readonly changeId: ChangeId })[]>;
  /** Inserts or replaces the change's report. */
  saveBaseReport(changeId: ChangeId, report: BaseReport): Promise<void>;
};

/** Plain API bound to an executor; the service wraps calls in one `transact` unit. */
export type UnitRepository = BaseReportRepository & {
  plan(changeId: ChangeId): Promise<UnitPlan | undefined>;
  unitById(id: UnitId): Promise<Unit | undefined>;
  /** In position order. */
  units(changeId: ChangeId): Promise<readonly Unit[]>;
  /** In `(unit, seq)` order. */
  receipts(changeId: ChangeId): Promise<readonly Receipt[]>;
  amendments(changeId: ChangeId): Promise<readonly Amendment[]>;
  amendmentByRequest(requestId: RequestId): Promise<Amendment | undefined>;
  unitByStuck(requestId: RequestId): Promise<Unit | undefined>;
  /** The Stuck requests of units not dropped, by unit id, then those of pending amendments, by id. */
  awaitedRequests(): Promise<
    readonly { readonly changeId: ChangeId; readonly requestId: RequestId }[]
  >;
  /** Inserts the plan at version 1 when `expectedVersion` is 0; else writes `plan` if the stored version is `expectedVersion`. */
  savePlan(plan: UnitPlan, expectedVersion: number): Promise<boolean>;
  /** Inserts or replaces by unit id. */
  putUnits(units: readonly Unit[]): Promise<void>;
  appendReceipt(receipt: Receipt): Promise<void>;
  /** Inserts or replaces by amendment id. */
  putAmendment(amendment: Amendment): Promise<void>;
};

export type UnitRepositoryFactory = (db: Kysely<UnitsTables>) => UnitRepository;

export type ChangeFacts = { get(changeId: ChangeId): Promise<ChangeInfo | undefined> };

export type ChangeSpec = { of(changeId: ChangeId): Promise<SpecFacts> };

export type PlanLimits = {
  of(changeId: ChangeId): Promise<{ fixRounds: number; maxUnits: number; maxCapabilities: number }>;
};

export type PlanGates = {
  approved(changeId: ChangeId, phaseId: string, iteration: number): Promise<boolean>;
};

export type UnitWorkspace = {
  open(changeId: ChangeId, unitName: string): Async<{ head: string }, "workspace-failed">;
  status(
    changeId: ChangeId,
    unitName?: string,
  ): Async<{ clean: boolean; head: string }, "workspace-failed">;
  /** Non-merge first-parent commits after `fromSha`, oldest first, with trailers. */
  commits(
    changeId: ChangeId,
    unitName: string,
    fromSha: string,
  ): Async<readonly CommitInfo[], "workspace-failed">;
  merge(
    changeId: ChangeId,
    unitName: string,
  ): Async<{ sha: string } | { conflict: readonly string[] }, "workspace-failed">;
  /** Whether `sha` is an ancestor of the change branch head. */
  isAncestor(changeId: ChangeId, sha: string): Async<boolean, "workspace-failed">;
  /**
   * Removes the unit's worktree and branch; success when they are gone already.
   *
   * @throws when they are kept, for example because the worktree has uncommitted changes.
   */
  remove(changeId: ChangeId, unitName: string): Promise<void>;
  changeHead(changeId: ChangeId): Async<string, "workspace-failed">;
};

export type VerifyTarget = { kind: "unit"; unit: string } | { kind: "change" };

type VerifyRunBase = {
  runId: VerifyRunId;
  unit?: string;
  kind: "unit" | "change" | "base";
  baseSha?: string;
  command: string;
};

/** A running run has no result yet; a finished one always has it. */
export type VerifyRunListing =
  | (VerifyRunBase & { state: "running" })
  | (VerifyRunBase & { state: "finished"; result: VerifyResult });

export type VerifyRuns = {
  run(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    target: VerifyTarget;
    command: string;
    signal?: AbortSignal;
  }): Promise<VerifyResult>;
  startBase(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    unit: string;
    base: string;
    command: string;
  }): Promise<void>;
  list(changeId: ChangeId): Promise<readonly VerifyRunListing[]>;
};

/** Never rejects; the adapter falls back to rules. */
export type BuildModeAdvisor = {
  decide(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    unitId: UnitId;
    difficulty: Difficulty;
    tags: readonly CapabilityTag[];
    unitCount: number;
  }): Promise<{ buildMode: BuildMode; source: "decider" | "rules" }>;
};

export type UnitsUnit = UnitOfWork<OutboxTables & UnitsTables, DomainEvent>;

/** Opens requests in the transaction of the unit it was handed with; both are idempotent by key. */
export type UnitRequestOpener = {
  openAmendment(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    unitId?: UnitId;
    unitName: string;
    op: "edit" | "add" | "drop";
    reason: string;
    sessionId?: SessionId;
    key: string;
    /** The version of the unit; absent for an `add`, which has no unit yet. */
    unitVersion?: number;
  }): Async<RequestId, "invalid-request">;
  /** Rejects when the request cannot be opened. */
  raiseStuck(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    unitId: UnitId;
    unitName: string;
    rounds: number;
    key: string;
    /** The version of the stuck unit. */
    unitVersion: number;
  }): Promise<RequestId>;
  /** Withdraws an open request with `reason`; does nothing for a closed or unknown one. */
  withdrawStuck(requestId: RequestId, reason: string): Promise<void>;
};

/** How a request that no longer waits ended. */
export type RequestOutcome =
  { readonly kind: "answered"; readonly optionId: string } | { readonly kind: "withdrawn" };

/** The requests of one `outcomes` call that ended, and those that could not be read. */
export type RequestOutcomes = {
  readonly ended: ReadonlyMap<RequestId, RequestOutcome>;
  readonly unread: readonly { readonly requestId: RequestId; readonly error: unknown }[];
};

export type RequestAnswers = {
  /**
   * The outcomes of the requests in `ids`; open and unknown requests are in neither list. A request
   * that cannot be read is listed in `unread` and does not reject the call.
   */
  outcomes(ids: readonly RequestId[]): Promise<RequestOutcomes>;
};

/** Brings the message about ended base runs to the change's main agent. */
export type BaseRunReports = {
  /** Idempotent by `key`; rejects when the message could not be stored. */
  send(req: { projectId: ProjectId; changeId: ChangeId; key: string; text: string }): Promise<void>;
};

/** Whether a plan may still be written, read in the transaction of the write. */
export type PlanGuard = {
  /**
   * `closed` or `paused` for such a change, `left-plan` outside a plan phase, `approved` once the
   * gate of the current iteration is.
   */
  state(changeId: ChangeId): Promise<PlanState>;
};

export type UnitRequests = {
  /**
   * Runs `work` in one transaction that holds both the units and the requests; `open` writes
   * and `guard` reads through it. `work` must read and write only through `unit`, and must open or withdraw a
   * request only after every check has passed: a returned refusal still commits. A throw rolls
   * back both. The caller publishes the returned events.
   */
  transact<T>(
    work: (unit: UnitsUnit, open: UnitRequestOpener, guard: PlanGuard) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>>;
};

/** An absent unit means no review ran. */
export type UnitReviews = {
  ofChange(
    changeId: ChangeId,
  ): Promise<ReadonlyMap<UnitId, { latestClean: boolean | undefined; openFindings: number }>>;
};
