import type {
  Async,
  ChangeId,
  Priority,
  ProjectId,
  RequestId,
  SessionId,
  Span,
  SpanAttributes,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type {
  Actor,
  Change,
  ChangeDocument,
  ChangeDocumentFields,
  ChangeErrorCode,
  DerivedStatus,
  ExitIssue,
  FlowPhase,
  PhasePosition,
  ProgressMark,
  ScopeState,
  TimelineStep,
} from "../domain/change.ts";
import { createBriefing } from "./brief-main-session.ts";
import * as commands from "./commands.ts";
import * as documents from "./document.ts";
import * as phaseGates from "./phase-gate.ts";
import * as progress from "./progress.ts";
import { continueMainSessions } from "./continue-main-sessions.ts";
import type { ChangesServiceDeps } from "./deps.ts";
import * as phases from "./phases.ts";
import type { ClosedChange } from "./ports.ts";
import * as reads from "./reads.ts";
import * as sessions from "./start.ts";

export type ReturnOutcome =
  | Readonly<{ kind: "moved"; change: Change }>
  | Readonly<{ kind: "stuck-raised"; requestId: RequestId }>;

/** A change as listed on the board: every field but the context package, plus its status. */
export type ChangeRow = Omit<Change, "context"> &
  Readonly<{ status: DerivedStatus; updatedAt: Date }>;

export type ReturnRequest = Readonly<{
  phaseId: string;
  reason: string;
  stuckRequestId?: RequestId;
}>;

export type ProgressReport = Readonly<{ text: string; mark: ProgressMark }>;

/** The gate of a change's current phase and whether the change must have it approved to leave. */
export type PhaseGate = Readonly<{
  phase: PhasePosition;
  gate: FlowPhase["gate"];
  required: boolean;
}>;

export type ChangesService = {
  /**
   * Writes the given fields of the change's document and keeps the others; a write that changes
   * no field keeps the version and records nothing. Refused with `invalid-document` without a
   * field or with a blank one, otherwise by the authoring rule (`decideAuthoring`).
   */
  writeDocument(
    id: ChangeId,
    fields: ChangeDocumentFields,
    actor: Actor,
  ): Async<ChangeDocument, ChangeErrorCode>;
  document(id: ChangeId): Promise<ChangeDocument | undefined>;
  /** Records a progress row of a started change, paused or not; the change stays as it is. */
  recordProgress(id: ChangeId, report: ProgressReport, actor: Actor): Async<void, ChangeErrorCode>;
  /** The listed row of one change, as in `listChanges`. */
  row(id: ChangeId): Async<ChangeRow, "change-not-found">;
  /** The gate of a started change's current phase; asks no phase exit check. */
  phaseGate(id: ChangeId): Async<PhaseGate, ChangeErrorCode>;
  create(input: unknown, actor: Actor): Async<Change, ChangeErrorCode>;
  appendContext(id: ChangeId, note: string, actor: Actor): Async<Change, ChangeErrorCode>;
  start(id: ChangeId, actor: Actor): Async<Change, ChangeErrorCode>;
  ensureMainSession(id: ChangeId): Async<Change, ChangeErrorCode>;
  replaceMainSession(id: ChangeId, actor: Actor): Async<Change, ChangeErrorCode>;
  /**
   * Continues the main session of every started change, one change after the other: opens a missing
   * one, replaces an ended one once and completes the briefing. Never rejects; a failure is logged
   * and does not stop the others. An app-start step, for after the session pool's recovery.
   */
  continueMainSessions(): Promise<void>;
  /** The session that holds the change's main role now; a failed read rejects. */
  mainSession(id: ChangeId): Promise<SessionId | undefined>;
  pause(id: ChangeId, actor: Actor): Async<Change, ChangeErrorCode>;
  resume(id: ChangeId, actor: Actor): Async<Change, ChangeErrorCode>;
  interrupt(id: ChangeId, actor: Actor): Async<Change, ChangeErrorCode>;
  abandon(id: ChangeId, actor: Actor): Async<Change, ChangeErrorCode>;
  recordMerge(id: ChangeId, sha: string): Async<Change, ChangeErrorCode>;
  /** Every failing exit condition that `recordMerge` would report now; changes nothing. */
  mergeIssues(id: ChangeId): Async<readonly ExitIssue[], ChangeErrorCode>;
  setPriority(id: ChangeId, priority: Priority, actor: Actor): Async<Change, ChangeErrorCode>;
  setDependencies(
    id: ChangeId,
    ids: readonly ChangeId[],
    actor: Actor,
  ): Async<Change, ChangeErrorCode>;
  nextPhase(id: ChangeId, actor: Actor): Async<Change, ChangeErrorCode>;
  returnToPhase(
    id: ChangeId,
    input: ReturnRequest,
    actor: Actor,
  ): Async<ReturnOutcome, ChangeErrorCode>;
  get(id: ChangeId): Async<Change, "change-not-found">;
  listChanges(projectId: ProjectId): Promise<readonly ChangeRow[]>;
  /** Rows of the project's changes that are not closed. */
  listOpenChanges(projectId: ProjectId): Promise<readonly ChangeRow[]>;
  /** Changes closed at or after `since`, last closed first, ties by id. */
  listClosedSince(projectId: ProjectId, since: Date): Promise<readonly ClosedChange[]>;
  timeline(id: ChangeId): Promise<readonly TimelineStep[]>;
  boardVersion(projectId: ProjectId): Promise<number>;
  /**
   * The names creating changes with `bases`, in that order, would get now; stores and reserves
   * nothing. Each base must be a valid base name (pattern and length of "Change names"), else the
   * answer is not a name a create would accept.
   */
  previewNames(projectId: ProjectId, bases: readonly string[]): Promise<readonly string[]>;
  slotOrder(projectId: ProjectId): Promise<readonly ChangeId[]>;
  scopeOf(id: ChangeId): Async<ScopeState, "change-not-found">;
};

type Command<V> = (span: Span) => Async<V, ChangeErrorCode>;

/** Wraps a command in `changes.<name>` with `change.id`; refusals set `error.code`. */
const commandOf =
  (deps: ChangesServiceDeps) =>
  <V>(name: string, id: ChangeId, run: Command<V>) =>
    traced(deps.tracer, `changes.${name}`, { "change.id": id }, run);

/** Wraps a read in `changes.<name>` with its attributes. */
const readOf =
  (deps: ChangesServiceDeps) =>
  <T>(name: string, attributes: SpanAttributes, run: () => Promise<T>) =>
    deps.tracer.span(`changes.${name}`, run, attributes);

function lifecycleCommands(deps: ChangesServiceDeps) {
  const command = commandOf(deps);
  return {
    create: (input: unknown, actor: Actor) =>
      traced(deps.tracer, "changes.create", {}, (span) =>
        commands.create(deps, span, input, actor),
      ),
    appendContext: (id: ChangeId, note: string, actor: Actor) =>
      command("appendContext", id, (s) => commands.appendContext(deps, s, id, note, actor)),
    pause: (id: ChangeId, actor: Actor) =>
      command("pause", id, (s) => commands.pause(deps, s, id, actor)),
    resume: (id: ChangeId, actor: Actor) =>
      command("resume", id, (s) => commands.resume(deps, s, id, actor)),
    interrupt: (id: ChangeId, actor: Actor) =>
      command("interrupt", id, (s) => commands.interrupt(deps, s, id, actor)),
    abandon: (id: ChangeId, actor: Actor) =>
      command("abandon", id, (s) => commands.abandon(deps, s, id, actor)),
    setPriority: (id: ChangeId, priority: Priority, actor: Actor) =>
      command("setPriority", id, (s) => commands.setPriority(deps, s, id, priority, actor)),
    setDependencies: (id: ChangeId, ids: readonly ChangeId[], actor: Actor) =>
      command("setDependencies", id, (s) => commands.setDependencies(deps, s, id, ids, actor)),
    writeDocument: (id: ChangeId, fields: ChangeDocumentFields, actor: Actor) =>
      command("writeDocument", id, (s) => documents.writeDocument(deps, s, id, fields, actor)),
    recordProgress: (id: ChangeId, report: ProgressReport, actor: Actor) =>
      command("recordProgress", id, (s) => progress.recordProgress(deps, s, id, report, actor)),
  };
}

function flowCommands(deps: ChangesServiceDeps) {
  const command = commandOf(deps);
  const briefed = { ...deps, brief: createBriefing(deps) };
  return {
    start: (id: ChangeId, actor: Actor) =>
      command("start", id, (s) => sessions.start(briefed, s, id, actor)),
    ensureMainSession: (id: ChangeId) =>
      command("ensureMainSession", id, (s) => sessions.ensureMainSession(briefed, s, id)),
    replaceMainSession: (id: ChangeId, actor: Actor) =>
      command("replaceMainSession", id, (s) => sessions.replaceMainSession(briefed, s, id, actor)),
    continueMainSessions: () => continueMainSessions(briefed),
    nextPhase: (id: ChangeId, actor: Actor) =>
      command("nextPhase", id, (s) => phases.nextPhase(deps, s, id, actor)),
    recordMerge: (id: ChangeId, sha: string) =>
      command("recordMerge", id, (s) => phases.recordMerge(deps, s, id, sha)),
    mergeIssues: (id: ChangeId) =>
      command("mergeIssues", id, (s) => phases.mergeIssues(deps, s, id)),
    returnToPhase: (id: ChangeId, input: ReturnRequest, actor: Actor) =>
      command("returnToPhase", id, (s) => phases.returnToPhase(deps, s, id, input, actor)),
  };
}

function readsOf(deps: ChangesServiceDeps) {
  const read = readOf(deps);
  return {
    mainSession: (id: ChangeId) =>
      read("mainSession", { "change.id": id }, () => deps.sessions.current(id)),
    get: (id: ChangeId) => read("get", { "change.id": id }, () => reads.getChange(deps, id)),
    listChanges: (projectId: ProjectId) =>
      read("listChanges", { "project.id": projectId }, () => reads.listChanges(deps, projectId)),
    listOpenChanges: (projectId: ProjectId) =>
      read("listOpenChanges", { "project.id": projectId }, () =>
        reads.listOpenChanges(deps, projectId),
      ),
    listClosedSince: (projectId: ProjectId, since: Date) =>
      read("listClosedSince", { "project.id": projectId }, () =>
        reads.listClosedSince(deps, projectId, since),
      ),
    timeline: (id: ChangeId) =>
      read("timeline", { "change.id": id }, () => reads.timeline(deps, id)),
    document: (id: ChangeId) =>
      read("document", { "change.id": id }, () => documents.document(deps, id)),
    row: (id: ChangeId) => read("row", { "change.id": id }, () => reads.changeRow(deps, id)),
    phaseGate: (id: ChangeId) =>
      read("phaseGate", { "change.id": id }, () => phaseGates.phaseGate(deps, id)),
    boardVersion: (projectId: ProjectId) =>
      read("boardVersion", { "project.id": projectId }, () => reads.boardVersion(deps, projectId)),
    previewNames: (projectId: ProjectId, bases: readonly string[]) =>
      read("previewNames", { "project.id": projectId }, () =>
        reads.previewNames(deps, projectId, bases),
      ),
    slotOrder: (projectId: ProjectId) =>
      read("slotOrder", { "project.id": projectId }, () => reads.slotOrder(deps, projectId)),
    scopeOf: (id: ChangeId) => read("scopeOf", { "change.id": id }, () => reads.scopeOf(deps, id)),
  };
}

export function createChangesService(deps: ChangesServiceDeps): ChangesService {
  return { ...lifecycleCommands(deps), ...flowCommands(deps), ...readsOf(deps) };
}
