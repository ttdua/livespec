/** Row of `review_round`. `advisory` is 0/1; times are epoch milliseconds. */
export interface ReviewRoundTable {
  id: string;
  project_id: string;
  change_id: string;
  phase_id: string;
  phase_kind: string;
  iteration: number;
  subject_unit_id: string | null;
  persona: string | null;
  number: number;
  reviewer_session: string;
  advisory: number;
  head_sha: string;
  state: string;
  summary: string | null;
  opened_at: number;
  completed_at: number | null;
}

/** Row of `review_finding`. `location`, `route`, `verdicts`, `rebuttals`, `decisions`, `disposition` are JSON text. */
export interface ReviewFindingTable {
  id: string;
  round_id: string;
  change_id: string;
  project_id: string;
  severity: string;
  category: string;
  title: string;
  location: string;
  evidence: string;
  fix: string;
  route: string;
  item_version: number;
  verdicts: string;
  rebuttals: string;
  decisions: string;
  choice: string | null;
  disposition: string | null;
  disposition_kind: string | null;
  target_id: string | null;
}

export interface ReviewBudgetTable {
  subject_key: string;
  budget_from: number;
  attempt: number;
  stuck_request_id: string | null;
}

export interface ReviewVersionTable {
  change_id: string;
  version: number;
}

export interface ReviewsTables {
  review_round: ReviewRoundTable;
  review_finding: ReviewFindingTable;
  review_budget: ReviewBudgetTable;
  review_version: ReviewVersionTable;
}
