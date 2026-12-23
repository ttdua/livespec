/** Row of `fixloop_build`. `state` and `release` are JSON text; times are epoch milliseconds. */
export interface FixLoopBuildTable {
  unit_id: string;
  change_id: string;
  project_id: string;
  run: number;
  budget_from: number;
  digest: string;
  dispatched_at: number;
  state_kind: string;
  state: string;
  release: string | null;
  settled: number;
}

/** Row of `fixloop_attempt`. `report` is JSON text. */
export interface FixLoopAttemptTable {
  unit_id: string;
  budget_from: number;
  round: number;
  session_id: string;
  change_id: string;
  task_id: string;
  opened_at: number;
  report: string | null;
}

/** Row of `fixloop_review`. `work` and `state` are JSON text; `round_id` repeats the one in `work`. */
export interface FixLoopReviewTable {
  session_id: string;
  task_id: string;
  change_id: string;
  project_id: string;
  phase_id: string;
  iteration: number;
  opened_at: number;
  blocked: string | null;
  work: string;
  round_id: string | null;
  state_kind: string;
  state: string;
}

export interface FixLoopTables {
  fixloop_build: FixLoopBuildTable;
  fixloop_attempt: FixLoopAttemptTable;
  fixloop_review: FixLoopReviewTable;
}
