import { EFFORTS, parseId, PROJECT_MODES } from "@livespec/contracts";
import * as v from "valibot";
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

const finite = v.pipe(v.number(), v.finite());

const entryRow = v.object({
  enabled: v.picklist([0, 1], "must be 0 or 1"),
  timeout_ms: v.pipe(v.number("must be a positive integer"), v.integer(), v.minValue(1)),
  position: v.pipe(v.number("must be an integer"), v.integer()),
});

const paramsRow = v.object({
  mode: v.picklist(PROJECT_MODES, "not a project mode"),
  low_max: finite,
  medium_max: finite,
  high_max: finite,
  lower_margin: finite,
});

const paramsJson = v.object({
  mode: v.picklist(PROJECT_MODES),
  lowMax: finite,
  mediumMax: finite,
  highMax: finite,
  lowerMargin: finite,
});

const effortJson = v.object({
  params: paramsJson,
  level: v.picklist(EFFORTS),
  noop: v.boolean(),
  probabilities: v.exactOptional(v.record(v.picklist(EFFORTS), finite)),
  score: v.exactOptional(finite),
});

const decisionRow = v.object({
  kind: v.picklist(KINDS, `must be one of ${KINDS.join(", ")}`),
  failed_entries: v.array(v.string(), "must be an array of strings"),
});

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

function describeIssues(issues: readonly v.BaseIssue<unknown>[], prefix: string): string[] {
  return issues.map((issue) => {
    const path = v.getDotPath(issue);
    return `${prefix}${path === null ? "" : `${path}: `}${issue.message}`;
  });
}

/** Parses a stored entry row; throws `corrupt decider <id>: …` on any defect. */
export function parseStoredEntry(row: DeciderEntriesTable): DeciderEntry {
  const parsed = v.safeParse(entryRow, row);
  if (!parsed.success) throw corrupt(`decider ${row.id}`, describeIssues(parsed.issues, ""));
  return {
    id: row.id,
    url: row.url,
    model: row.model,
    keyEnv: row.key_env,
    timeoutMs: parsed.output.timeout_ms,
    enabled: parsed.output.enabled === 1,
    position: parsed.output.position,
  };
}

/** Parses a stored parameter row; throws `corrupt effort parameters <mode>: …` on any defect. */
export function parseStoredParameters(row: EffortParamsTable): EffortParameters {
  const parsed = v.safeParse(paramsRow, row);
  if (!parsed.success) {
    throw corrupt(`effort parameters ${row.mode}`, describeIssues(parsed.issues, ""));
  }
  const p = parsed.output;
  return {
    mode: p.mode,
    lowMax: p.low_max,
    mediumMax: p.medium_max,
    highMax: p.high_max,
    lowerMargin: p.lower_margin,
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

  const shape = v.safeParse(decisionRow, {
    kind: row.kind,
    failed_entries: parseJson(row.failed_entries),
  });
  if (!shape.success) problems.push(...describeIssues(shape.issues, ""));

  const answer = row.answer === null ? undefined : parseJson(row.answer);
  if (row.answer !== null && answer === undefined) problems.push("answer: must be JSON");

  const effort = row.effort === null ? undefined : v.safeParse(effortJson, parseJson(row.effort));
  if (effort?.success === false) problems.push(...describeIssues(effort.issues, "effort."));

  if (problems.length > 0 || !projectId.ok || !shape.success) {
    throw corrupt(`decision ${row.id}`, problems);
  }
  return {
    id: row.id,
    projectId: projectId.value,
    ...(changeId?.ok === true ? { changeId: changeId.value } : {}),
    ...(sessionId?.ok === true ? { sessionId: sessionId.value } : {}),
    ...(row.milestone_id === null ? {} : { milestoneId: row.milestone_id }),
    kind: shape.output.kind,
    requestId: row.request_id,
    occurredAt,
    entry: row.entry,
    failedEntries: shape.output.failed_entries,
    answer,
    reason: row.reason,
    ...(effort?.success === true ? { effort: effort.output } : {}),
  };
}
