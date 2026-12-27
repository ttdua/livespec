import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import type { ChatQuestion, RedirectTarget } from "./domain/clarification.ts";
import type { ChatMessage, ChatThread, NewChatMessage } from "./domain/message.ts";
import type { Settler } from "./domain/clarification.ts";

/** What a listed question shows next to its message. */
export type ChatEntryQuestion = Readonly<{
  messageId: string;
  choices: readonly RedirectTarget[];
  open: boolean;
  /** Index of the choice it was settled with; absent while open or when settled with none of them. */
  chosen?: number;
}>;

export type ChatEntry = Readonly<{
  message: ChatMessage;
  routing?: RoutingRecord;
  /** On a user message whose question is open. */
  waiting?: true;
  /** On a question. */
  question?: ChatEntryQuestion;
}>;
export type PageDirection = "older" | "newer";
export type ChatPage = Readonly<{
  entries: readonly ChatEntry[];
  next?: string;
  previous?: string;
}>;

export type PendingSubmission = Readonly<{ message: ChatMessage; attempt: number; note?: string }>;

/** Position after which a paged read continues, in `(project_id, seq)` order. */
export type PendingCursor = Readonly<{ projectId: ProjectId; seq: number }>;

/** A page of at most `limit` items; `next` is absent when fewer than `limit` were read. */
export type PageOf<T> = Readonly<{ items: readonly T[]; next?: PendingCursor }>;

export type PageRequest = Readonly<{ after?: PendingCursor; limit: number }>;

export type Conversation = Readonly<{ conversationId: string; wakes: number }>;

/** What a question stores next to its message. */
export type NewQuestion = Pick<ChatQuestion, "messageId" | "attempt" | "choices">;

/** The question `questionId` about the message `messageId`, whose claim is not done. */
export type ClaimedQuestion = Readonly<{
  projectId: ProjectId;
  messageId: string;
  questionId: string;
}>;

/** Storage of chat messages and the conversation bookkeeping. Messages are never changed or deleted. */
export interface ChatStore {
  /** `added` is `false` when the project already holds a message with `m.key`. */
  insert(m: NewChatMessage): Promise<{ message: ChatMessage; added: boolean }>;
  /**
   * Stores the message `m` with its question `q` and sets the clarified attempt of the message
   * asked about, all or nothing. `added` is `false`, and nothing is stored, when the project already
   * holds a message with `m.key`.
   */
  insertQuestion(
    m: NewChatMessage,
    q: NewQuestion,
  ): Promise<{ message: ChatMessage; added: boolean }>;
  get(p: ProjectId, id: string): Promise<ChatMessage | undefined>;
  /** The stored messages among `ids`, oldest first. */
  many(p: ProjectId, ids: readonly string[]): Promise<readonly ChatMessage[]>;
  /** The question asked about the message for its routing attempt `attempt`. */
  questionAbout(p: ProjectId, messageId: string, attempt: number): Promise<ChatMessage | undefined>;
  /**
   * Questions whose settlement is not done, newest first within a project. A question whose
   * `attempt` is below the routed attempt of the message it asks about is left out.
   */
  unsettledQuestions(p: ProjectId): Promise<readonly ChatMessage[]>;
  /**
   * Questions of every project claimed and not done, oldest first. Only ids are read, so a question
   * whose content is corrupt is listed too.
   */
  claimedQuestions(): Promise<readonly ClaimedQuestion[]>;
  /** Claims the question for `target`; `false`, changing nothing, when it is already claimed. */
  claimQuestion(
    p: ProjectId,
    messageId: string,
    attempt: number,
    target: RedirectTarget,
    by: Settler,
  ): Promise<boolean>;
  /** Clears the claim of a question unless it is done. */
  releaseQuestion(p: ProjectId, messageId: string, attempt: number): Promise<void>;
  /** Marks the settlement of each question done. */
  finishQuestions(
    p: ProjectId,
    items: readonly Readonly<{ messageId: string; attempt: number }>[],
  ): Promise<void>;
  /**
   * Newest first, only those of `thread` when given; references and widgets included. Without
   * `fromSeq`, the newest `limit` messages older than `beforeSeq` when given. With `fromSeq`, the
   * oldest `limit` messages from `fromSeq` on.
   */
  page(
    p: ProjectId,
    opts: { limit: number; thread?: ChatThread } & (
      { beforeSeq?: number; fromSeq?: undefined } | { fromSeq: number; beforeSeq?: undefined }
    ),
  ): Promise<readonly ChatMessage[]>;
  /** Raises the submitted attempt of a message; never lowers it. */
  markSubmitted(p: ProjectId, id: string, attempt: number): Promise<void>;
  /**
   * The service marks at `routingAttempt(record)`, the attempt the resubmission uses; a stored
   * redirect raises the attempt, so it clears the mark with no separate write (see `isHandedBack`).
   * Atomic: marks only when the message is not marked at `attempt` or later, and reports whether it
   * did, so of two concurrent hand-backs one loses. The reason is kept for a resubmission after a restart.
   */
  markHandedBack(
    p: ProjectId,
    id: string,
    attempt: number,
    at: Date,
    reason: string,
  ): Promise<boolean>;
  /** True while the mark was made at `currentAttempt`; a redirect raises the attempt and so clears it. */
  isHandedBack(p: ProjectId, id: string, currentAttempt: number): Promise<boolean>;
  /** The reason of the hand-back made at `attempt` (empty when none was kept); undefined when not marked at it. */
  handedBackReason(p: ProjectId, id: string, attempt: number): Promise<string | undefined>;
  /**
   * User messages not yet submitted at their attempt, oldest first: top-level ones and, whatever
   * their thread, the ones marked handed back (a plain thread reply is routed by the application).
   * `note` is the hand-back reason of a handed-back one.
   */
  pendingSubmissions(p: ProjectId): Promise<readonly PendingSubmission[]>;
  /** The same selection over all projects, in `(project_id, seq)` order, one page at a time. */
  pendingSubmissionsPage(page: PageRequest): Promise<PageOf<PendingSubmission>>;
  /**
   * Raises the routed attempt of each message to its `attempt`, never lowers it: the marker lags the
   * routing log, which stays the truth. One write; no write for empty input.
   */
  markRouted(p: ProjectId, items: readonly { id: string; attempt: number }[]): Promise<void>;
  /** The ids among `items` whose hand-back mark was made at the item's `attempt`. */
  handedBackAmong(
    p: ProjectId,
    items: readonly { id: string; attempt: number }[],
  ): Promise<ReadonlySet<string>>;
  /**
   * Messages of one project submitted at their current attempt whose routing is not known to be
   * done at it, oldest first: never routed, or handed back at an attempt the marker has not passed.
   * `attempt` is the one the conversation worked on.
   */
  routingCandidates(
    p: ProjectId,
    page: PageRequest,
  ): Promise<PageOf<{ id: string; attempt: number }>>;
  /** User thread replies the application has not routed, submitted or handed back, one page at a time. */
  pendingThreadRepliesPage(page: PageRequest): Promise<PageOf<ChatMessage>>;
  /**
   * Keeps the route of an event whose delivery failed (`route` is serialized text), so a later wake
   * or start delivers it again; a second call for the event changes nothing.
   */
  rememberUndelivered(p: ProjectId, eventId: string, route: string): Promise<void>;
  /** Undelivered routes, oldest first. */
  undelivered(
    p?: ProjectId,
  ): Promise<readonly { projectId: ProjectId; eventId: string; route: string }[]>;
  forgetUndelivered(p: ProjectId, eventId: string): Promise<void>;
  /** Counts a failed redelivery of the event; returns the new count, 0 when it is not kept. */
  recordRedeliveryFailure(p: ProjectId, eventId: string): Promise<number>;
  conversationOf(p: ProjectId): Promise<Conversation | undefined>;
  /** Keeps the first conversation of a project; returns the stored id. */
  saveConversation(p: ProjectId, conversationId: string): Promise<string>;
  /** Counts one successful wake; returns the new count, 0 without a conversation. */
  recordWake(p: ProjectId): Promise<number>;
  rememberOwnRequest(requestId: string): Promise<void>;
  isOwnRequest(requestId: string): Promise<boolean>;
  /**
   * Marks the scope decision with request key `key` on the change as being opened by the
   * orchestrator, before the open: its `request.opened` can be delivered before the open returns.
   */
  markScopeDecisionPending(p: ProjectId, changeId: ChangeId, key: string): Promise<void>;
  /**
   * Ends the mark of `key`: with the opened request's id, remembers it as an own request
   * (`isOwnRequest`); without one (a refused open), drops the mark.
   */
  resolveScopeDecision(p: ProjectId, key: string, requestId: string | undefined): Promise<void>;
  /** Drops every unresolved mark: after a restart no open is in flight, so a mark is stale. */
  clearPendingScopeDecisions(): Promise<void>;
  /** True while any scope decision on the change is being opened by the orchestrator. */
  hasPendingScopeDecision(p: ProjectId, changeId: ChangeId): Promise<boolean>;
}
