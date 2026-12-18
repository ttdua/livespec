/** Row of `scout_survey`. Times are epoch milliseconds; `result` is JSON text. */
export interface ScoutSurveyTable {
  id: string;
  task_id: string;
  project_id: string;
  subject_kind: string;
  subject_id: string;
  dispatcher: string;
  task: string;
  state: string;
  result: string | null;
  version: number;
  opened_at: number;
  closed_at: number | null;
}

/** Row of `scout_finding`. `files` and `evidence` are JSON text. */
export interface ScoutFindingTable {
  survey_id: string;
  seq: number;
  text: string;
  files: string;
  evidence: string;
  recorded_at: number;
}

export interface ScoutsTables {
  scout_survey: ScoutSurveyTable;
  scout_finding: ScoutFindingTable;
}
