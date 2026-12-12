import {
  EFFORTS,
  type Effort,
  isOneOf,
  isRecord,
  parseId,
  PROJECT_MODES,
} from "@livespec/contracts";
import type { DeciderEntry } from "../domain/entry.ts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { DecisionKind, DecisionRecord } from "../domain/records.ts";
import type { DeciderEntriesTable, DecisionsTable, EffortParamsTable } from "./schema.ts";

const KINDS = [
  "session",
  "effort",
  "build-mode",
  "scoring",
] as const satisfies readonly DecisionKind[];

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function corrupt(owner: string, problems: readonly string[]): Error {
  return new Error(`corrupt ${owner}: ${problems.join("; ")}`);
}

/** Parses a stored entry row; throws `corrupt decider <id>: …` on any defect. */
export function parseStoredEntry(row: DeciderEntriesTable): DeciderEntry {
  const problems: string[] = [];
  if (row.enabled !== 0 && row.enabled !== 1) problems.push("enabled: must be 0 or 1");
  if (!Number.isInteger(row.timeout_ms) || row.timeout_ms <= 0) {
    problems.push("timeoutMs: must be a positive integer");
  }
  if (!Number.isInteger(row.position)) problems.push("position: must be an integer");
  if (problems.length > 0) throw corrupt(`decider ${row.id}`, problems);
  return {
    id: row.id,
    url: row.url,
    model: row.model,
    keyEnv: row.key_env,
    timeoutMs: row.timeout_ms,
    enabled: row.enabled === 1,
    position: row.position,
  };
}

/** Parses a stored parameter row; throws `corrupt effort parameters <mode>: …` on any defect. */
export function parseStoredParameters(row: EffortParamsTable): EffortParameters {
  const values = [row.low_max, row.medium_max, row.high_max, row.lower_margin];
  const problems: string[] = [];
  if (!isOneOf(PROJECT_MODES, row.mode)) problems.push("mode: not a project mode");
  if (!values.every(isNumber)) problems.push("values: must be finite numbers");
  if (problems.length > 0) throw corrupt(`effort parameters ${row.mode}`, problems);
  if (!isOneOf(PROJECT_MODES, row.mode)) throw corrupt(`effort parameters ${row.mode}`, ["mode"]);
  return {
    mode: row.mode,
    lowMax: row.low_max,
    mediumMax: row.medium_max,
    highMax: row.high_max,
    lowerMargin: row.lower_margin,
  };
}

function parseEffortParams(v: unknown): EffortParameters | undefined {
  if (!isRecord(v) || !isOneOf(PROJECT_MODES, v["mode"])) return undefined;
  const { lowMax, mediumMax, highMax, lowerMargin } = v;
  if (!isNumber(lowMax) || !isNumber(mediumMax) || !isNumber(highMax) || !isNumber(lowerMargin)) {
    return undefined;
  }
  return { mode: v["mode"], lowMax, mediumMax, highMax, lowerMargin };
}

function parseProbabilities(v: unknown): Partial<Record<Effort, number>> | undefined | null {
  if (v === undefined) return undefined;
  if (!isRecord(v)) return null;
  const out: Partial<Record<Effort, number>> = {};
  for (const [key, value] of Object.entries(v)) {
    if (!isOneOf(EFFORTS, key) || !isNumber(value)) return null;
    out[key] = value;
  }
  return out;
}

function parseEffort(raw: string): DecisionRecord["effort"] | undefined {
  const v = parseJson(raw);
  if (!isRecord(v)) return undefined;
  const params = parseEffortParams(v["params"]);
  const level = v["level"];
  const noop = v["noop"];
  const probabilities = parseProbabilities(v["probabilities"]);
  const score = v["score"];
  if (params === undefined || !isOneOf(EFFORTS, level) || typeof noop !== "boolean") {
    return undefined;
  }
  if (probabilities === null || (score !== undefined && !isNumber(score))) return undefined;
  return {
    params,
    level,
    noop,
    ...(probabilities === undefined ? {} : { probabilities }),
    ...(score === undefined ? {} : { score }),
  };
}

/** Parses a stored decision row; throws `corrupt decision <id>: …` on any defect. */
export function parseStoredDecision(row: DecisionsTable): DecisionRecord {
  const problems: string[] = [];
  const occurredAt = new Date(row.occurred_at);
  if (Number.isNaN(occurredAt.getTime())) problems.push("occurredAt: must be an ISO date");
  const projectId = parseId("project", row.project_id);
  if (!projectId.ok) problems.push("projectId: invalid");
  const changeId = row.change_id === null ? undefined : parseId("change", row.change_id);
  if (changeId?.ok === false) problems.push("changeId: invalid");
  const sessionId = row.session_id === null ? undefined : parseId("session", row.session_id);
  if (sessionId?.ok === false) problems.push("sessionId: invalid");
  if (!isOneOf(KINDS, row.kind)) problems.push(`kind: must be one of ${KINDS.join(", ")}`);
  const failed = parseJson(row.failed_entries);
  if (!Array.isArray(failed) || !failed.every((f) => typeof f === "string")) {
    problems.push("failedEntries: must be an array of strings");
  }
  const answer = row.answer === null ? undefined : parseJson(row.answer);
  if (row.answer !== null && answer === undefined) problems.push("answer: must be JSON");
  const effort = row.effort === null ? undefined : parseEffort(row.effort);
  if (row.effort !== null && effort === undefined) problems.push("effort: malformed");
  if (
    problems.length > 0 ||
    !projectId.ok ||
    !isOneOf(KINDS, row.kind) ||
    !Array.isArray(failed) ||
    !failed.every((f): f is string => typeof f === "string")
  ) {
    throw corrupt(`decision ${row.id}`, problems);
  }
  return {
    id: row.id,
    projectId: projectId.value,
    ...(changeId?.ok ? { changeId: changeId.value } : {}),
    ...(sessionId?.ok ? { sessionId: sessionId.value } : {}),
    ...(row.milestone_id === null ? {} : { milestoneId: row.milestone_id }),
    kind: row.kind,
    requestId: row.request_id,
    occurredAt,
    entry: row.entry,
    failedEntries: failed,
    answer,
    reason: row.reason,
    ...(effort === undefined ? {} : { effort }),
  };
}
