import {
  EFFORTS,
  MODEL_TIERS,
  PHASE_KINDS,
  SESSION_ROLES,
  idOf,
  isOneOf,
  type UsageRecord,
} from "@livespec/contracts";
import type { Insertable } from "kysely";
import type { UsageRecordRow, UsageRecordsTable } from "./schema.ts";

const ROLES = [...SESSION_ROLES, "decider"] as const;

function corrupt(id: string, what: string, value: string): Error {
  return new Error(`corrupt usage record ${id}: unknown ${what} ${value}`);
}

export function recordToRow(r: UsageRecord): Insertable<UsageRecordsTable> {
  return {
    id: r.id,
    at: r.at.getTime(),
    project_id: r.projectId,
    shaping_id: r.shapingId ?? null,
    change_id: r.changeId ?? null,
    unit_id: r.unitId ?? null,
    session_id: r.sessionId ?? null,
    role: r.role,
    phase_kind: r.phaseKind ?? null,
    agent_id: r.agentId ?? null,
    model_id: r.modelId,
    tier: r.tier ?? null,
    effort: r.effort ?? null,
    input: r.tokens.input,
    output: r.tokens.output,
    cache_read: r.tokens.cacheRead,
    cache_write: r.tokens.cacheWrite,
    duration_ms: r.durationMs,
    decider_entry: r.deciderEntry ?? null,
  };
}

export function rowToRecord(row: UsageRecordRow): UsageRecord {
  if (!isOneOf(ROLES, row.role)) throw corrupt(row.id, "role", row.role);
  if (row.phase_kind !== null && !isOneOf(PHASE_KINDS, row.phase_kind)) {
    throw corrupt(row.id, "phase", row.phase_kind);
  }
  if (row.tier !== null && !isOneOf(MODEL_TIERS, row.tier)) {
    throw corrupt(row.id, "tier", row.tier);
  }
  if (row.effort !== null && !isOneOf(EFFORTS, row.effort)) {
    throw corrupt(row.id, "effort", row.effort);
  }
  return {
    id: idOf("usage-record", row.id),
    at: new Date(row.at),
    projectId: idOf("project", row.project_id),
    ...(row.shaping_id === null ? {} : { shapingId: idOf("shaping", row.shaping_id) }),
    ...(row.change_id === null ? {} : { changeId: idOf("change", row.change_id) }),
    ...(row.unit_id === null ? {} : { unitId: idOf("unit", row.unit_id) }),
    ...(row.session_id === null ? {} : { sessionId: idOf("session", row.session_id) }),
    role: row.role,
    ...(row.phase_kind === null ? {} : { phaseKind: row.phase_kind }),
    ...(row.agent_id === null ? {} : { agentId: idOf("agent", row.agent_id) }),
    modelId: row.model_id,
    ...(row.tier === null ? {} : { tier: row.tier }),
    ...(row.effort === null ? {} : { effort: row.effort }),
    tokens: {
      input: row.input,
      output: row.output,
      cacheRead: row.cache_read,
      cacheWrite: row.cache_write,
    },
    durationMs: row.duration_ms,
    ...(row.decider_entry === null ? {} : { deciderEntry: row.decider_entry }),
  };
}
