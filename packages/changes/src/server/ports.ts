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
  ChangeDocument,
  ExitIssue,
  Flow,
  FlowPhase,
  PackPin,
  PhasePosition,
  StatusReason,
  StepKind,
  TimelineStep,
} from "../domain/change.ts";
import type { LatestStuck } from "../domain/return.ts";
import type { ChangesDb, ChangesTables } from "../store/schema.ts";

/** `openOnly` leaves out the steps of closed changes. */
export type StepReadOptions = Readonly<{ openOnly?: boolean }>;

/** A closed change as the recently-closed read returns it: no pin, phase or dependencies. */
export type ClosedChange = Readonly<{
  id: ChangeId;
  name: string;
  outcome: "merged" | "abandoned";
  closedAt: Date;
}>;

/** Plain API bound to an executor; the service wraps calls in one `transact` unit. */
export type ChangeRepository = {
  get(id: ChangeId): Promise<Change | undefined>;
  byProject(projectId: ProjectId): Promise<readonly Change[]>;
  /** The project's changes that are not closed, in the order of `byProject`. */
  openByProject(projectId: ProjectId): Promise<readonly Change[]>;
  /** Every started, open change of every project, oldest first, ties by id. */
  started(): Promise<readonly Change[]>;
  /** The project's changes closed at or after `since`, last closed first, ties by id. */
  closedSince(projectId: ProjectId, since: Date): Promise<readonly ClosedChange[]>;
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
  document(id: ChangeId): Promise<ChangeDocument | undefined>;
  /** Stores the document, in place of the one the change had. */
  saveDocument(document: ChangeDocument): Promise<void>;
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

/** `replaced` is true only when a new session took over from another. */
export type Replaced = Readonly<{ session: SessionId; replaced: boolean }>;

/** The main sessions of changes; every operation names the change, never a session. */
export type MainSessions = {
  /** The change's main session, opened when it has none and replaced when it has ended. */
  open(req: { projectId: ProjectId; changeId: ChangeId }): Async<SessionId, "unavailable">;
  /** The session that holds the change's main role now, ended or not. */
  current(id: ChangeId): Promise<SessionId | undefined>;
  /** A new session in place of the current one, asked for by the user. */
  replace(id: ChangeId): Async<Replaced, "unavailable">;
  /** `replace` only when the current session has ended; otherwise answers it. */
  replaceEnded(id: ChangeId): Async<Replaced, "unavailable">;
  interrupt(id: ChangeId): Async<void, "unavailable">;
  /** Stops every main session of the change that has not ended. */
  close(id: ChangeId): Promise<void>;
};

/** Marks an Input as an effort milestone: the pool re-decides effort when it is stored. */
export type PhaseTrigger = Readonly<{ kind: "phase"; id: string }>;

export type InputSink = {
  enqueue(req: {
    projectId: ProjectId;
    sessionId: SessionId;
    key: string;
    text: string;
    /** Defaults to `instruction`. */
    class?: "instruction" | "signal";
    trigger?: PhaseTrigger;
  }): Async<void, "invalid-input" | "session-not-found">;
  /**
   * Which main sessions of the change were given `key`, or `key` followed by a session id.
   * `held`: the current one has it in any state, or an earlier one has it unread; `earlier`:
   * only earlier ones have it, read; `none`: no session has it.
   */
  given(q: { changeId: ChangeId; key: string }): Promise<"held" | "earlier" | "none">;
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

/** `stored`: the request was already there; `first` and `again` opened one. */
export type RaisedStuck = Readonly<{ id: RequestId; was: "stored" | "first" | "again" }>;

/**
 * Raises the Stuck request of the iterations cap. Answers the newest one of the change and
 * iteration count while it is open or allows the return, else opens the next one.
 */
export type StuckRaiser = {
  raise(req: { changeId: ChangeId; iterations: number; reason: string }): Promise<RaisedStuck>;
};

/**
 * The writes outside the changes tables that belong to closing or returning a change, made in
 * the running unit. A refusal has written nothing.
 */
export type ChangeClosing = {
  /**
   * Turns the change's spec delta into doc versions and stores the work that follows a merge;
   * the issues that refuse the merge, or none when it was recorded.
   */
  merged(req: {
    projectId: ProjectId;
    changeId: ChangeId;
    sha: string;
  }): Promise<readonly ExitIssue[]>;
  /**
   * Discards the change's spec delta, releasing its locks, and stores the work that follows an
   * abandon; refused while the merge of the change is being completed.
   */
  abandoned(req: {
    projectId: ProjectId;
    changeId: ChangeId;
  }): Promise<"done" | "merge-in-progress">;
  /**
   * Hears an accepted return of the change, also one that is held at the iterations cap; refused
   * while the merge of the change is being completed.
   */
  returned(req: {
    projectId: ProjectId;
    changeId: ChangeId;
  }): Promise<"done" | "merge-in-progress">;
};

/** The gates of a change, read and written in the unit. */
export type BoundGates = Pick<GateStatus, "approved"> & {
  /** Withdraws every open gate of the change with `reason`. */
  withdrawOpen(changeId: ChangeId, reason: string): Promise<void>;
};

/** The revision of a change's plan, which rises whenever the plan is revised. */
export type PlanRevisions = {
  /** Absent when the change has no plan. */
  current(changeId: ChangeId): Promise<number | undefined>;
};

/** The ports that read and write in the unit they were handed out with. */
export type BoundPorts = Readonly<{
  stuck: StuckRaiser;
  closing: ChangeClosing;
  gates: BoundGates;
  deltas: SpecDeltas;
  plans: PlanRevisions;
}>;

export type ChangeUnits = {
  /**
   * Runs `work` in one transaction that commits its writes and those of the bound ports
   * together; a throw rolls all of them back.
   *
   * A refusal returned by `work` still commits, so write only after every check has passed.
   * Inside `work`, read and write only through `unit` and `bound`.
   */
  transact<T>(
    work: (unit: ChangeUnit, bound: BoundPorts) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>>;
};

export type StuckRequests = {
  /** The newest Stuck request of the iterations cap for that count, if one was raised. */
  latest(req: { changeId: ChangeId; iterations: number }): Promise<LatestStuck | undefined>;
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
  /** The findings a new context of the change lists. */
  of(changeId: ChangeId): Promise<readonly IncomingFinding[]>;
  /** Gives the change's main session the incoming findings it does not hold yet. */
  handOver(changeId: ChangeId): Promise<void>;
};
