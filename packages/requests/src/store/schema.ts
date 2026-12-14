/** Row of `request`. Times are epoch milliseconds; JSON columns are text; flags are 0/1. */
export interface RequestTable {
  id: string;
  project_id: string;
  kind: string;
  subject_kind: string;
  change_id: string | null;
  unit_id: string | null;
  shaping_id: string | null;
  origin: string;
  phase_id: string | null;
  iteration: number | null;
  asker: string | null;
  content: string;
  state: string;
  is_open: number;
  awaiting_revision: number;
  blocking: number;
  round: number;
  revision: number;
  version: number;
  opened_at: number;
  idempotency_key: string | null;
}

export interface RequestRoundTable {
  request_id: string;
  round: number;
  content: string;
  outcome: string;
  notes: string | null;
  comments: string | null;
  at: number | null;
}

export interface RequestMessageTable {
  request_id: string;
  seq: number;
  author: string;
  text: string;
  at: number;
}

export interface RequestsTables {
  request: RequestTable;
  request_round: RequestRoundTable;
  request_message: RequestMessageTable;
}
