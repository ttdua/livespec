import type { Selectable } from "kysely";

/** Row of `verify_runs`. Times are epoch milliseconds. */
export interface VerifyRunsTable {
  id: string;
  project_id: string;
  change_id: string;
  unit_id: string | null;
  session_id: string | null;
  target_kind: string;
  /** JSON of the target, without credentials. */
  target: string;
  base_sha: string | null;
  command: string;
  timeout_ms: number;
  state: string;
  outcome: string | null;
  exit_code: number | null;
  signal: string | null;
  reason: string | null;
  duration_ms: number | null;
  output_tail: string | null;
  started_at: number;
  finished_at: number | null;
}

export interface VerifyTables {
  verify_runs: VerifyRunsTable;
}

export type VerifyRunRow = Selectable<VerifyRunsTable>;
