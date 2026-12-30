import type { Change, ChangeErrorCode, ClosedChange } from "@livespec/changes";
import type {
  Async,
  ChangeId,
  ForgeErrorCode,
  ModelRef,
  Priority,
  ProjectId,
  RepoRef,
  SessionId,
  ShapingId,
} from "@livespec/contracts";
import type { InputErrorCode, RoutingErrorCode, RoutingRecord } from "@livespec/inputs";
import type { RequestErrorCode } from "@livespec/requests";
import type { Shaping, ShapingErrorCode, ShapingSource } from "@livespec/shapings";
import type { OrchestratorErrorCode } from "../domain/errors.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { NoticeFacts } from "../domain/texts.ts";

/** Codes the service returns: its own plus the passthrough codes of the modules it calls. */
export type ServiceErrorCode =
  | OrchestratorErrorCode
  | ChangeErrorCode
  | ShapingErrorCode
  | RequestErrorCode
  | InputErrorCode
  | RoutingErrorCode
  | ForgeErrorCode;

export type RoutingStep =
  | { readonly kind: "record"; readonly raw: unknown }
  | {
      readonly kind: "redirect";
      readonly messageId: string;
      readonly raw: unknown;
      /** Remove no issue link: the change being left is closed. */
      readonly keepLinks?: boolean;
    };

export interface ChangesPort {
  get(id: ChangeId): Promise<Change | undefined>;
  /** The session that holds the change's main role now. */
  mainSession(id: ChangeId): Promise<SessionId | undefined>;
  ensureMainSession(id: ChangeId): Async<Change, ChangeErrorCode>;
  /**
   * Appends `note` to the change's context and stores the routing in one transaction; a refused
   * routing rolls the append back, so a refusal leaves no note. Events are published after commit.
   */
  appendContextAndRoute(input: {
    readonly projectId: ProjectId;
    readonly changeId: ChangeId;
    readonly note: string;
    readonly routing: RoutingStep;
  }): Async<
    RoutingRecord,
    ChangeErrorCode | "invalid-routing" | "already-routed" | "routing-not-found" | "store-failed"
  >;
  command(
    id: ChangeId,
    action: "start" | "pause" | "resume" | "interrupt",
    actor: "user",
  ): Async<Change, ChangeErrorCode>;
  setPriority(id: ChangeId, priority: Priority): Async<Change, ChangeErrorCode>;
  /** Changes of the project that are not closed, with their derived status. */
  listOpen(projectId: ProjectId): Promise<readonly OpenUnit[]>;
  /** Changes of the project closed at or after `since`, last closed first. */
  listClosedSince(projectId: ProjectId, since: Date): Promise<readonly ClosedChange[]>;
}

export type OpenUnit = Readonly<{
  id: string;
  title: string;
  status: string;
  /** Issue numbers it handles, distinct and ascending; absent when none. */
  issues?: readonly number[];
  openedAt: Date;
}>;

/** The issue numbers of each change of a project, from routing links and approved Shapings. */
export type ChangeIssuesRead = (
  projectId: ProjectId,
) => Promise<ReadonlyMap<ChangeId, readonly number[]>>;

export type IssueLabel = Readonly<{ projectId: ProjectId; issue: number; label: string }>;

/** The issue labels the application added itself; only those may be removed. */
export interface IssueLabelStore {
  has(k: IssueLabel): Promise<boolean>;
  /** Idempotent. */
  add(k: IssueLabel): Promise<void>;
  remove(k: IssueLabel): Promise<void>;
}

export interface ShapingsPort {
  open(input: {
    readonly projectId: ProjectId;
    readonly title: string;
    readonly sources: readonly [ShapingSource, ...ShapingSource[]];
    readonly key: string;
  }): Async<Shaping, ShapingErrorCode>;
  addSources(id: ShapingId, sources: readonly ShapingSource[]): Async<Shaping, ShapingErrorCode>;
  get(id: ShapingId): Promise<Shaping | undefined>;
  /** True when the Shaping of the project holds the message as a source; false for an unknown or foreign Shaping. */
  holdsMessage(projectId: ProjectId, id: ShapingId, messageId: string): Promise<boolean>;
  /** Shapings of the project that are neither approved nor declined, with their derived status. */
  listOpen(projectId: ProjectId): Promise<readonly OpenUnit[]>;
}

export type WaitingRequest = Readonly<{ id: string; kind: string; title: string; openedAt: Date }>;

export interface RequestsPort {
  open(raw: unknown): Async<{ id: string }, RequestErrorCode>;
  listWaiting(projectId: ProjectId): Promise<readonly WaitingRequest[]>;
}

export interface ProjectsPort {
  get(
    projectId: ProjectId,
  ): Promise<{ id: ProjectId; repo: RepoRef; orchestratorModel: ModelRef } | undefined>;
}

/**
 * The conversation of a project. The implementation (the runtime) records a submission with
 * `ChatStore.markSubmitted` once it has accepted the message; the service never marks, because only
 * the runtime knows whether the model was available.
 */
export interface ConversationPort {
  submitMessage(
    projectId: ProjectId,
    message: ChatMessage,
    attempt: number,
    note?: string,
  ): Promise<void>;
  /** Wakes the conversation with `relay.text`; while the model is unavailable writes `relay.notice` instead. */
  relay(projectId: ProjectId, relay: RelaySubmission): Promise<void>;
  /** Writes a notice entry that never starts a run; creates the conversation when missing. */
  notice(projectId: ProjectId, notice: NoticeFacts): Promise<void>;
}

/**
 * A relay: its conversation request id (`relay:<eventId>` or `relay:<projectId>:<reportId>`), the
 * input text, and the notice written in its place while the model is unavailable.
 */
export type RelaySubmission = Readonly<{ requestId: string; text: string; notice: NoticeFacts }>;

/** Late-bound conversation: before `fill`, every call is a no-op and messages stay pending. */
export type ConversationLink = ConversationPort & { fill(port: ConversationPort): void };
