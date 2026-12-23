import type {
  Async,
  ChangeId,
  DomainEvent,
  ProjectId,
  RequestId,
  SessionId,
} from "@livespec/contracts";
import type { OutboxTables, TransactResult, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type {
  Change,
  ExitIssue,
  Flow,
  FlowPhase,
  PackPin,
  PhasePosition,
  StatusReason,
  StepKind,
  TimelineStep,
} from "../domain/change.ts";
import type { ChangesDb, ChangesTables } from "../store/schema.ts";

/** `openOnly` leaves out the steps of closed changes. */
export type StepReadOptions = Readonly<{ openOnly?: boolean }>;

/** Plain API bound to an executor; the service wraps calls in one `transact` unit. */
export type ChangeRepository = {
  get(id: ChangeId): Promise<Change | undefined>;
  byProject(projectId: ProjectId): Promise<readonly Change[]>;
  /** The project's changes that are not closed, in the order of `byProject`. */
  openByProject(projectId: ProjectId): Promise<readonly Change[]>;
  byIds(ids: readonly ChangeId[]): Promise<readonly Change[]>;
  byKey(projectId: ProjectId, key: string): Promise<Change | undefined>;
  /** Every name ever used in the project, closed changes included. */
  names(projectId: ProjectId): Promise<ReadonlySet<string>>;
  /** Rejects on a duplicate id, name or key. */
  insert(change: Change, key?: string): Promise<void>;
  /** Writes `change` (its own `version` is the new one) if the stored version is `expectedVersion`. */
  save(change: Change, expectedVersion: number): Promise<boolean>;
  appendSteps(steps: readonly TimelineStep[]): Promise<void>;
  timeline(changeId: ChangeId): Promise<readonly TimelineStep[]>;
  /** Latest step time per change of the project; changes without steps are absent. */
  lastStepAt(projectId: ProjectId, opts?: StepReadOptions): Promise<ReadonlyMap<ChangeId, Date>>;
  stepsOfKind(
    projectId: ProjectId,
    kind: StepKind,
    opts?: StepReadOptions,
  ): Promise<readonly TimelineStep[]>;
  bumpBoard(projectId: ProjectId): Promise<number>;
  board(projectId: ProjectId): Promise<number>;
};

export type ChangeRepositoryFactory = (db: Kysely<ChangesDb>) => ChangeRepository;

export type PackFlows = {
  pin(projectId: ProjectId): Async<PackPin, "project-not-found" | "pack-not-installed">;
  flow(versionId: string): Promise<Flow | undefined>;
};

export type ProjectRuleValues = Readonly<{
  dependencyBlock: "start" | "build";
  planGate: "always" | "on-escalation";
}>;

export type ProjectRules = {
  rules(projectId: ProjectId): Promise<ProjectRuleValues | undefined>;
};

export type SpecDeltas = { has(changeId: ChangeId): Promise<boolean> };

export type GateStatus = {
  approved(changeId: ChangeId, phaseId: string, iteration: number): Promise<boolean>;
  escalated(changeId: ChangeId, phaseId: string, iteration: number): Promise<boolean>;
};

export type PhaseExitCheck = {
  issues(input: {
    change: Change;
    phase: FlowPhase;
    iteration: number;
  }): Promise<readonly ExitIssue[]>;
};

export type StatusSignalSource = {
  signals(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, readonly StatusReason[]>>;
};

export type MainSessions = {
  open(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    generation: number;
  }): Async<SessionId, "unavailable">;
  replace(req: {
    changeId: ChangeId;
    from: SessionId;
    generation: number;
  }): Async<SessionId, "unavailable">;
  interrupt(session: SessionId): Async<void, "unavailable">;
  close(session: SessionId): Promise<void>;
};

/** Marks an Input as an effort milestone: the pool re-decides effort when it is stored. */
export type PhaseTrigger = Readonly<{ kind: "phase"; id: string }>;

export type InputSink = {
  enqueue(req: {
    projectId: ProjectId;
    sessionId: SessionId;
    key: string;
    text: string;
    trigger?: PhaseTrigger;
  }): Async<void, "invalid-input" | "session-not-found">;
};

/** Renders the phase entry text of a change that entered (or returned to) a phase. */
export type PhaseEntries = {
  render(req: {
    change: Change;
    phase: PhasePosition;
    returnedFrom?: Readonly<{ phaseId: string; reason: string }>;
  }): Async<string, "unavailable">;
};

export type ChangeUnit = UnitOfWork<OutboxTables & ChangesTables, DomainEvent>;

/** Raises the Stuck request of the iterations cap, once per change and iteration count. */
export type StuckRaiser = {
  raise(req: { changeId: ChangeId; iterations: number; reason: string }): Promise<RequestId>;
};

export type StuckRequests = {
  /**
   * Runs `work` in one transaction that commits its writes and the raised request together; a
   * throw rolls both back. The transaction belongs to this port because only its implementation
   * can write on both sides of it.
   *
   * A refusal returned by `work` still commits, so raise only after every check has passed.
   * Inside `work`, read and write only through `unit`.
   */
  transact<T>(
    work: (unit: ChangeUnit, stuck: StuckRaiser) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>>;
  answer(req: {
    changeId: ChangeId;
    id: RequestId;
  }): Promise<"allowing" | "not-allowing" | "pending">;
};

/** A review finding linked to a change; delivered with its context package at Start. */
export type IncomingFinding = Readonly<{
  findingId: string;
  title: string;
  severity: string;
  location: string;
  evidence: string;
  fix: string;
  originChangeId: ChangeId;
  reason: string;
}>;

export type IncomingFindings = {
  of(changeId: ChangeId): Promise<readonly IncomingFinding[]>;
};
