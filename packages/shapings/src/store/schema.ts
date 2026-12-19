import type { OutboxTables } from "@livespec/store";

/** Row of `shaping`. Times are epoch milliseconds; `brief` and `outcome` are JSON text. */
export interface ShapingTable {
  id: string;
  project_id: string;
  title: string;
  stage: string;
  round: number;
  review_request_id: string | null;
  pack_id: string;
  workflow_pack_version_id: string;
  pack_number: number;
  brief: string | null;
  outcome: string | null;
  decline_reason: string | null;
  opened_at: number;
  activated_at: number | null;
  closed_at: number | null;
  updated_at: number;
  version: number;
  idempotency_key: string | null;
}

export interface ShapingSourceTable {
  shaping_id: string;
  seq: number;
  kind: string;
  ref: string;
  version: string;
  title: string | null;
  added_at: number;
  /** Source text; null when none was given. */
  content: string | null;
  /** JSON array of capability tags; null when none were given. */
  tags: string | null;
}

export interface ShapingRelatedIssueTable {
  shaping_id: string;
  number: number;
  title: string;
  state: string;
  reason: string;
}

export interface ShapingFindingTable {
  shaping_id: string;
  seq: number;
  claim: string;
  status: string;
  evidence: string;
  round: number;
  recorded_at: number;
}

export interface ShapingStepTable {
  shaping_id: string;
  seq: number;
  kind: string;
  at: number;
  actor: string;
  round: number;
  detail: string | null;
}

export interface ShapingBoardTable {
  project_id: string;
  version: number;
}

/** Issues a change covers, recorded when a Shaping is approved. */
export interface ShapingChangeIssueTable {
  project_id: string;
  change_id: string;
  issue: number;
}

export interface ShapingsTables {
  shaping: ShapingTable;
  shaping_source: ShapingSourceTable;
  shaping_related_issue: ShapingRelatedIssueTable;
  shaping_finding: ShapingFindingTable;
  shaping_step: ShapingStepTable;
  shaping_board: ShapingBoardTable;
  shaping_change_issue: ShapingChangeIssueTable;
}

/** Handle the repository runs on: a plain connection or a unit's transaction. */
export type ShapingsDb = OutboxTables & ShapingsTables;
