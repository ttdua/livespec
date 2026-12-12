import type { OutboxTables } from "@livespec/store";
import type { Selectable } from "kysely";

/** Row of `usage_records`. Times are epoch milliseconds. */
export interface UsageRecordsTable {
  id: string;
  at: number;
  project_id: string;
  shaping_id: string | null;
  change_id: string | null;
  unit_id: string | null;
  session_id: string | null;
  role: string;
  phase_kind: string | null;
  agent_id: string | null;
  model_id: string;
  tier: string | null;
  effort: string | null;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  duration_ms: number;
  decider_entry: string | null;
}

export interface UsageChangeEventsTable {
  event_id: string;
  project_id: string;
  change_id: string;
  kind: string;
  phase_kind: string | null;
  at: number;
}

export interface UsageRequestsTable {
  request_id: string;
  opened_event_id: string;
  project_id: string;
  change_id: string | null;
  kind: string;
  opened_at: number;
  answered_at: number | null;
}

export interface UsageReviewsTable {
  event_id: string;
  project_id: string;
  change_id: string;
  unit_id: string | null;
  phase_kind: string;
  persona: string | null;
  round: number;
  findings: number;
  at: number;
}

export interface UsageUnitAttemptsTable {
  event_id: string;
  project_id: string;
  change_id: string;
  unit_id: string;
  round: number;
  outcome: string;
  at: number;
}

export interface UsageDecisionsTable {
  event_id: string;
  project_id: string;
  decision: string;
  entry: string;
  /** JSON array of entry names. */
  failed_entries: string;
  at: number;
}

export interface UsagePricesTable {
  model_id: string;
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  updated_at: number;
}

export interface UsageAliasesTable {
  from_model_id: string;
  to_model_id: string;
  updated_at: number;
}

export interface UsageSettingsTable {
  id: number;
  retention_days: number;
  version: number;
  updated_at: number;
}

export interface UsageTables {
  usage_records: UsageRecordsTable;
  usage_change_events: UsageChangeEventsTable;
  usage_requests: UsageRequestsTable;
  usage_reviews: UsageReviewsTable;
  usage_unit_attempts: UsageUnitAttemptsTable;
  usage_decisions: UsageDecisionsTable;
  usage_prices: UsagePricesTable;
  usage_aliases: UsageAliasesTable;
  usage_settings: UsageSettingsTable;
}

/** Handle the usage repositories run on: a plain connection or a unit's transaction. */
export type UsageDb = OutboxTables & UsageTables;

export type UsageRecordRow = Selectable<UsageRecordsTable>;
