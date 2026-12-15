/** Row of `unit_plan`. `lock` is JSON text. */
export interface UnitPlanTable {
  change_id: string;
  project_id: string;
  change_name: string;
  version: number;
  base_sha: string | null;
  lock: string | null;
}

/** Row of `unit`. `contract` and `classification` are JSON text; `dropped` is 0/1. */
export interface UnitTable {
  id: string;
  change_id: string;
  name: string;
  position: number;
  contract: string;
  classification: string;
  digest: string;
  locked_digest: string | null;
  dropped: number;
  budget_from: number;
  stuck_request_id: string | null;
}

/** Row of `unit_receipt`. `body` is JSON text; `at` is epoch milliseconds. */
export interface UnitReceiptTable {
  unit_id: string;
  seq: number;
  change_id: string;
  body: string;
  at: number;
}

export interface UnitAmendmentTable {
  id: string;
  change_id: string;
  unit_name: string;
  request_id: string;
  body: string;
  state: string;
}

export interface UnitsTables {
  unit_plan: UnitPlanTable;
  unit: UnitTable;
  unit_receipt: UnitReceiptTable;
  unit_amendment: UnitAmendmentTable;
}
