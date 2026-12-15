import type { OutboxTables } from "@livespec/store";
import type { Generated } from "kysely";

/** Row of `inputs`. Times are epoch milliseconds; `position` is the queue order. */
export interface InputsTable {
  position: Generated<number>;
  id: string;
  project_id: string;
  session_id: string;
  class: string;
  text: string;
  idempotency_key: string;
  state: string;
  enqueued_at: number;
  /** Set when the Input was acknowledged with a line. */
  ack_line: string | null;
}

export interface InputTransitionsTable {
  input_id: string;
  seq: number;
  kind: string;
  session_id: string;
  delivery: string | null;
  at: number;
}

export interface RoutingRecordsTable {
  project_id: string;
  message_id: string;
  decision: string;
  change_id: string | null;
  input_id: string | null;
  reason: string;
  /** JSON array of quotes. */
  evidence: string;
  at: number;
}

export interface RoutingRedirectsTable {
  project_id: string;
  message_id: string;
  seq: number;
  decision: string;
  change_id: string | null;
  input_id: string | null;
  at: number;
}

export interface InputsTables {
  inputs: InputsTable;
  input_transitions: InputTransitionsTable;
  routing_records: RoutingRecordsTable;
  routing_redirects: RoutingRedirectsTable;
}

/** What the repositories and services run against: the inputs tables plus the shared outbox. */
export type InputsDb = OutboxTables & InputsTables;
