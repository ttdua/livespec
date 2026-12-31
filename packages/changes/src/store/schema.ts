import type { OutboxTables } from "@livespec/store";
/** Row of `change`. Times are epoch milliseconds; `context` and `state` are JSON text. */
export interface ChangeTable {
  id: string;
  project_id: string;
  name: string;
  created_at: number;
  priority: string;
  follow_up_of: string | null;
  shaping_id: string | null;
  context: string;
  state: string;
  version: number;
  idempotency_key: string | null;
}

export interface ChangeDependencyTable {
  change_id: string;
  depends_on: string;
}

export interface ChangeStepTable {
  change_id: string;
  seq: number;
  kind: string;
  at: number;
  actor: string;
  phase_id: string | null;
  phase_kind: string | null;
  iteration: number | null;
  reason: string | null;
  detail: string | null;
}

export interface ChangeDocumentTable {
  change_id: string;
  problem: string | null;
  scope: string | null;
  out_of_scope: string | null;
  design: string | null;
  version: number;
  updated_at: number;
}

export interface ChangeBoardTable {
  project_id: string;
  version: number;
}

/** Handle the repository runs on: a plain connection or a unit's transaction. */
export type ChangesDb = OutboxTables & ChangesTables;

export interface ChangesTables {
  change: ChangeTable;
  change_dependency: ChangeDependencyTable;
  change_step: ChangeStepTable;
  change_board: ChangeBoardTable;
  change_document: ChangeDocumentTable;
}
