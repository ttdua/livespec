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
  rubric_version: number | null;
  brief_chars: number | null;
}

/** Row of `decider_decision_triggers`; unique on `(session_id, trigger_id)` when `session_id` is set. */
export interface DecisionTriggersTable {
  decision_id: string;
  session_id: string | null;
  trigger_id: string;
  kind: string;
  position: number;
}

export interface DecidersTables {
  decider_entries: DeciderEntriesTable;
  decider_settings: DeciderSettingsTable;
  decider_effort_params: EffortParamsTable;
  decider_tier_params: TierParamsTable;
  decider_decisions: DecisionsTable;
  decider_decision_triggers: DecisionTriggersTable;
  decider_tuning_targets: TuningTargetsTable;
  decider_tuning_policy: TuningPolicyTable;
  decider_tuning_state: TuningStateTable;
  decider_tuning_history: TuningHistoryTable;
}

/** Row of `decider_tuning_targets`; `shares` is JSON text, `set_at` ISO text. */
export interface TuningTargetsTable {
  mode: string;
  kind: string;
  shares: string;
  set_at: string;
}

/** Row of `decider_tuning_policy`; `id` is always 1, `policy` is JSON text. */
export interface TuningPolicyTable {
  id: number;
  policy: string;
}

/** Row of `decider_tuning_state`; `state` is JSON text (dates as ISO text). */
export interface TuningStateTable {
  parameter: string;
  mode: string;
  state: string;
}

/** Row of `decider_tuning_history`; `applied` is 0 or 1, the JSON columns are text, `at` is ISO text. */
export interface TuningHistoryTable {
  id: string;
  parameter: string;
  mode: string;
  cause: string;
  applied: number;
  from_value: string;
  to_value: string;
  at: string;
  metrics: string;
  reverts_id: string | null;
  line: string;
}
