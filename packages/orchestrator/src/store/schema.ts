import type { OutboxTables } from "@livespec/store";
import type { Generated } from "kysely";

/** Row of `orchestrator_chat_messages`. Times are epoch milliseconds; `seq` is per project. */
export interface ChatMessagesTable {
  project_id: string;
  seq: number;
  id: string;
  author: string;
  text: string;
  thread_kind: string | null;
  thread_id: string | null;
  reply_to: string | null;
  idempotency_key: string;
  /** Attempt number last submitted to the conversation; 0 = never. */
  submitted_attempt: number;
  /** Attempt number at which the message was handed back; null = never. */
  handed_back_attempt: number | null;
  handed_back_at: number | null;
  /** Reason given with the hand-back; null before any, kept for a resubmission after a restart. */
  handed_back_reason: string | null;
  /** Routing attempt of the latest record the orchestrator stored; null = not known to be routed. */
  routed_attempt: number | null;
  created_at: number;
}

export interface ChatRefsTable {
  project_id: string;
  message_id: string;
  position: number;
  role: string;
  kind: string;
  ref_id: string;
  version: number;
}

export interface ConversationsTable {
  project_id: string;
  conversation_id: string;
  /** Successful wakes so far. */
  wakes: number;
}

export interface OwnRequestsTable {
  request_id: string;
}

/** A scope decision the orchestrator is opening; the row lives from before the open until it resolves. */
export interface PendingScopeDecisionsTable {
  project_id: string;
  idempotency_key: string;
  change_id: string;
}

/** An event whose relay or notice failed to reach the conversation; deleted once delivered. */
export interface UndeliveredEventsTable {
  seq: Generated<number>;
  project_id: string;
  event_id: string;
  /** The serialized route (relay or notice) to deliver. */
  route: string;
  /** Failed redeliveries so far. */
  attempts: Generated<number>;
}

/** A label the application added to an issue itself. */
export interface IssueLabelsTable {
  project_id: string;
  issue: number;
  label: string;
}

export interface OrchestratorTables {
  orchestrator_issue_labels: IssueLabelsTable;
  orchestrator_undelivered_events: UndeliveredEventsTable;
  orchestrator_chat_messages: ChatMessagesTable;
  orchestrator_chat_refs: ChatRefsTable;
  orchestrator_conversations: ConversationsTable;
  orchestrator_own_requests: OwnRequestsTable;
  orchestrator_pending_scope_decisions: PendingScopeDecisionsTable;
}

export type OrchestratorDb = OutboxTables & OrchestratorTables;
