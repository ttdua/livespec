import type { Generated } from "kysely";

/** Row of `sessions`; `work` is JSON, times are ISO-8601 text. */
export interface SessionsTable {
  id: string;
  project_id: string;
  subject_kind: string;
  subject_id: string;
  role: string;
  generation: number | null;
  task_id: string;
  role_key: Generated<string>;
  cwd: string;
  work: string;
  phase_kind: string | null;
  /** JSON `{versionId, phaseId}`. */
  pack: string | null;
  /** JSON of a `WorkBrief`; null for sessions opened without one. */
  brief: string | null;
  decision_id: string | null;
  unit_id: string | null;
  attempt: number | null;
  /** JSON list of `ModelRef`. */
  tried_models: string | null;
  /** JSON `{model?, effort}`. */
  pin: string | null;
  priority: Generated<string>;
  paused: Generated<number>;
  agent_id: string | null;
  model_id: string | null;
  effort: string | null;
  agent_session_id: string | null;
  state: string;
  warm_until: string | null;
  activity_version: Generated<number>;
  created_at: string;
  ended_at: string | null;
  end_reason: string | null;
  /** Highest Input position at an interrupt; set while the session waits after one. */
  hold_after: number | null;
}

export interface SessionEffortTriggersTable {
  input_id: string;
  session_id: string;
  kind: string;
  trigger_id: string;
  outcome: string | null;
  decision_id: string | null;
  decided_at: string | null;
}

export interface SessionActivityTable {
  session_id: string;
  seq: number;
  kind: string;
  text: string;
  at: string;
  /** JSON of a `ToolSummary`. */
  summary: string | null;
  /** JSON of a `ToolDetail`; never read with a page. */
  detail: string | null;
}

/** One turn of a session. */
export interface SessionTurnsTable {
  session_id: string;
  seq: number;
  state: string;
  tool_calls: number;
  failed_tool_calls: number;
  at: string;
}

/** A type, not an interface: `$extendTables` needs its implicit index signature. */
export type SessionsTables = {
  sessions: SessionsTable;
  session_effort_triggers: SessionEffortTriggersTable;
  session_activity: SessionActivityTable;
  session_turns: SessionTurnsTable;
};
