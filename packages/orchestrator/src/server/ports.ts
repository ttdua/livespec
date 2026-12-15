import type { Change, ChangeErrorCode } from "@livespec/changes";
import type {
  Async,
  ChangeId,
  ModelRef,
  Priority,
  ProjectId,
  RepoRef,
  ShapingId,
} from "@livespec/contracts";
import type { InputErrorCode, RoutingErrorCode, RoutingRecord } from "@livespec/inputs";
import type { RequestErrorCode } from "@livespec/requests";
import type { Shaping, ShapingErrorCode } from "@livespec/shapings";
import type { OrchestratorErrorCode } from "../domain/errors.ts";
import type { ChatMessage } from "../domain/message.ts";

/** Codes the service returns: its own plus the passthrough codes of the modules it calls. */
export type ServiceErrorCode =
  | OrchestratorErrorCode
  | ChangeErrorCode
  | ShapingErrorCode
  | RequestErrorCode
  | InputErrorCode
  | RoutingErrorCode;

export type ForwardRouting =
  | { readonly kind: "record"; readonly raw: unknown }
  | { readonly kind: "redirect"; readonly messageId: string; readonly raw: unknown };

export interface ChangesPort {
  get(id: ChangeId): Promise<Change | undefined>;
  ensureMainSession(id: ChangeId): Async<Change, ChangeErrorCode>;
  /**
   * Appends `note` to the change's context and stores the routing in one transaction; a refused
   * routing rolls the append back, so a refusal leaves no note. Events are published after commit.
   */
  appendContextAndRoute(input: {
    readonly projectId: ProjectId;
    readonly changeId: ChangeId;
    readonly note: string;
    readonly routing: ForwardRouting;
  }): Async<
    RoutingRecord,
    ChangeErrorCode | "invalid-routing" | "already-routed" | "routing-not-found"
  >;
  command(
    id: ChangeId,
    action: "start" | "pause" | "resume" | "interrupt",
    actor: "user",
  ): Async<Change, ChangeErrorCode>;
  setPriority(id: ChangeId, priority: Priority): Async<Change, ChangeErrorCode>;
  /** Changes of the project that are not closed, with their derived status. */
  listOpen(projectId: ProjectId): Promise<readonly OpenUnit[]>;
}

export type OpenUnit = Readonly<{ id: string; title: string; status: string }>;

export type MessageSource = Readonly<{ kind: "message"; messageId: string; version: "1" }>;

export interface ShapingsPort {
  open(input: {
    readonly projectId: ProjectId;
    readonly title: string;
    readonly sources: readonly [MessageSource];
    readonly key: string;
  }): Async<Shaping, ShapingErrorCode>;
  addSources(id: ShapingId, sources: readonly MessageSource[]): Async<Shaping, ShapingErrorCode>;
  get(id: ShapingId): Promise<Shaping | undefined>;
  /** Shapings of the project that are neither approved nor declined, with their derived status. */
  listOpen(projectId: ProjectId): Promise<readonly OpenUnit[]>;
}

export type WaitingRequest = Readonly<{ id: string; kind: string; title: string }>;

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
  relay(projectId: ProjectId, requestId: string, text: string): Promise<void>;
  notice(projectId: ProjectId, text: string): Promise<void>;
}

/** Late-bound conversation: before `fill`, every call is a no-op and messages stay pending. */
export type ConversationLink = ConversationPort & { fill(port: ConversationPort): void };
