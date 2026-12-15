import type { DeciderEntry } from "../domain/entry.ts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { DecisionRecord } from "../domain/records.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import type {
  DeciderEntriesTable,
  DecisionsTable,
  DecisionTriggersTable,
  EffortParamsTable,
  TierParamsTable,
} from "./schema.ts";

/** Row codecs: domain values to table rows. Reads go through `parse-stored.ts`. */
export function entryToRow(e: DeciderEntry): DeciderEntriesTable {
  return {
    id: e.id,
    url: e.url,
    model: e.model,
    key_env: e.keyEnv,
    timeout_ms: e.timeoutMs,
    enabled: e.enabled ? 1 : 0,
    position: e.position,
  };
}

export function parametersToRow(p: EffortParameters): EffortParamsTable {
  return {
    mode: p.mode,
    low_max: p.lowMax,
    medium_max: p.mediumMax,
    high_max: p.highMax,
    lower_margin: p.lowerMargin,
  };
}

export function tierParametersToRow(p: TierParameters): TierParamsTable {
  return {
    mode: p.mode,
    basic_max: p.basicMax ?? null,
    broad_max: p.broadMax,
    frontier_min: p.frontierMin ?? null,
  };
}

export function decisionToRow(r: DecisionRecord): DecisionsTable {
  return {
    id: r.id,
    project_id: r.projectId,
    change_id: r.changeId ?? null,
    session_id: r.sessionId ?? null,
    kind: r.kind,
    request_id: r.requestId,
    occurred_at: r.occurredAt.toISOString(),
    entry: r.entry,
    failed_entries: JSON.stringify(r.failedEntries),
    answer: r.answer === undefined ? null : JSON.stringify(r.answer),
    reason: r.reason,
    effort: r.effort === undefined ? null : JSON.stringify(r.effort),
    tier: r.tier === undefined ? null : JSON.stringify(r.tier),
    answered_by: r.answeredBy ?? null,
    mode: r.mode ?? null,
    role: r.role ?? null,
    rubric_version: r.rubricVersion ?? null,
    brief_chars: r.briefChars ?? null,
  };
}

export function triggerRows(r: DecisionRecord): DecisionTriggersTable[] {
  return (r.triggers ?? []).map((t, position) => ({
    decision_id: r.id,
    session_id: r.sessionId ?? null,
    trigger_id: t.id,
    kind: t.kind,
    position,
  }));
}
