/** Row of `decider_entries`; `enabled` is 0 or 1. The key value is never stored, only `key_env`. */
export interface DeciderEntriesTable {
  id: string;
  url: string;
  model: string;
  key_env: string;
  timeout_ms: number;
  enabled: number;
  position: number;
}

/** Row of `decider_settings`; the only key today is `strategy`. */
export interface DeciderSettingsTable {
  key: string;
  value: string;
}

/** Row of `decider_effort_params`. */
export interface EffortParamsTable {
  mode: string;
  low_max: number;
  medium_max: number;
  high_max: number;
  lower_margin: number;
}

/** Row of `decider_tier_params`; NULL `basic_max` / `frontier_min` = no such cut. */
export interface TierParamsTable {
  mode: string;
  basic_max: number | null;
  broad_max: number;
  frontier_min: number | null;
}

/** Row of `decider_decisions`. `occurred_at` is ISO text; `failed_entries`, `answer`, `effort` and `tier` are JSON text (NULL = absent); `answered_by` NULL = absent. */
export interface DecisionsTable {
  id: string;
  project_id: string;
  change_id: string | null;
  session_id: string | null;
  milestone_id: string | null;
  kind: string;
  request_id: string;
  occurred_at: string;
  entry: string;
  failed_entries: string;
  answer: string | null;
  reason: string;
  effort: string | null;
  tier: string | null;
  answered_by: string | null;
  mode: string | null;
  role: string | null;
  milestone_kind: string | null;
}

export interface DecidersTables {
  decider_entries: DeciderEntriesTable;
  decider_settings: DeciderSettingsTable;
  decider_effort_params: EffortParamsTable;
  decider_tier_params: TierParamsTable;
  decider_decisions: DecisionsTable;
}
