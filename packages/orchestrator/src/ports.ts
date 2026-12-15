import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import type { ChatMessage, NewChatMessage } from "./domain/message.ts";

export type ChatEntry = Readonly<{ message: ChatMessage; routing?: RoutingRecord }>;
export type ChatPage = Readonly<{ entries: readonly ChatEntry[]; next?: string }>;

export type Conversation = Readonly<{ conversationId: string; wakes: number }>;

/** Storage of chat messages and the conversation bookkeeping. Messages are never changed or deleted. */
export interface ChatStore {
  /** `added` is `false` when the project already holds a message with `m.key`. */
  insert(m: NewChatMessage): Promise<{ message: ChatMessage; added: boolean }>;
  get(p: ProjectId, id: string): Promise<ChatMessage | undefined>;
  /** Newest first, messages older than `beforeSeq` when given; references and widgets included. */
  page(p: ProjectId, opts: { beforeSeq?: number; limit: number }): Promise<readonly ChatMessage[]>;
  /** Raises the submitted attempt of a message; never lowers it. */
  markSubmitted(p: ProjectId, id: string, attempt: number): Promise<void>;
  /**
   * The service marks at `routingAttempt(record)`, the attempt the resubmission uses; a stored
   * redirect raises the attempt, so it clears the mark with no separate write (see `isHandedBack`).
   */
  markHandedBack(p: ProjectId, id: string, attempt: number, at: Date): Promise<void>;
  /** True while the mark was made at `currentAttempt`; a redirect raises the attempt and so clears it. */
  isHandedBack(p: ProjectId, id: string, currentAttempt: number): Promise<boolean>;
  /** Top-level user messages not yet submitted at their attempt, oldest first. */
  pendingSubmissions(p?: ProjectId): Promise<readonly { message: ChatMessage; attempt: number }[]>;
  /**
   * User messages submitted to the conversation at their current attempt, oldest first. A thread
   * reply is in it only when it was handed to the conversation (never when the application routed it).
   */
  submittedMessages(p: ProjectId): Promise<readonly { id: string; attempt: number }[]>;
  /** All user messages posted in a thread, oldest first; the service drops the ones already routed. */
  pendingThreadReplies(): Promise<readonly ChatMessage[]>;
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
