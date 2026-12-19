import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import type {
  FindingEvidence,
  FindingFile,
  ScoutFinding,
  ScoutResult,
  Survey,
  SurveyState,
  SurveySubject,
} from "../domain/survey.ts";
import type { ScoutFindingTable, ScoutSurveyTable } from "./schema.ts";

const Str = v.string();
const Int = v.pipe(v.number(), v.integer());

const FilesSchema = v.array(v.object({ path: Str, line: v.exactOptional(Int) }));
const EvidenceSchema = v.array(
  v.variant("kind", [
    v.object({ kind: v.literal("file"), path: Str, line: Int }),
    v.object({ kind: v.literal("command"), command: Str, output: Str }),
    v.object({ kind: v.literal("link"), url: Str }),
  ]),
);
const ResultSchema = v.object({ summary: Str, openPoints: v.array(Str) });

export function findingToRow(surveyId: string, f: ScoutFinding): ScoutFindingTable {
  return {
    survey_id: surveyId,
    seq: f.seq,
    text: f.text,
    files: JSON.stringify(f.files),
    evidence: JSON.stringify(f.evidence),
    recorded_at: f.recordedAt.getTime(),
  };
}

export function rowToFinding(row: ScoutFindingTable): ScoutFinding {
  const owner = `scout finding ${row.survey_id}#${row.seq}`;
  const files: readonly FindingFile[] = parseStoredJson(FilesSchema, row.files, owner);
  const evidence: readonly FindingEvidence[] = parseStoredJson(EvidenceSchema, row.evidence, owner);
  return {
    seq: row.seq,
    text: row.text,
    files,
    evidence,
    recordedAt: new Date(row.recorded_at),
  };
}

type StateColumns = Pick<ScoutSurveyTable, "state" | "result" | "closed_at">;

export function stateToColumns(state: SurveyState): StateColumns {
  if (state.kind === "open") return { state: "open", result: null, closed_at: null };
  if (state.kind === "abandoned") {
    return { state: "abandoned", result: null, closed_at: state.closedAt.getTime() };
  }
  return {
    state: "submitted",
    result: JSON.stringify(state.result),
    closed_at: state.closedAt.getTime(),
  };
}

function rowToState(row: ScoutSurveyTable): SurveyState {
  const owner = `scout survey ${row.id}`;
  const closedAt = () => {
    if (row.closed_at === null) throw new Error(`corrupt ${owner}: missing close time`);
    return new Date(row.closed_at);
  };
  switch (row.state) {
    case "open":
      return { kind: "open" };
    case "abandoned":
      return { kind: "abandoned", closedAt: closedAt() };
    case "submitted": {
      if (row.result === null) throw new Error(`corrupt ${owner}: missing result`);
      const result: ScoutResult = parseStoredJson(ResultSchema, row.result, owner);
      return { kind: "submitted", result, closedAt: closedAt() };
    }
    default:
      throw new Error(`corrupt ${owner}: invalid state`);
  }
}

export const subjectToColumns = (
  s: SurveySubject,
): Pick<ScoutSurveyTable, "subject_kind" | "subject_id"> =>
  s.kind === "shaping"
    ? { subject_kind: "shaping", subject_id: s.shapingId }
    : { subject_kind: "change", subject_id: s.changeId };

function rowToSubject(row: ScoutSurveyTable): SurveySubject {
  const owner = `scout survey ${row.id}`;
  if (row.subject_kind === "shaping") {
    return { kind: "shaping", shapingId: storedId("shaping", owner, row.subject_id) };
  }
  if (row.subject_kind === "change") {
    return { kind: "change", changeId: storedId("change", owner, row.subject_id) };
  }
  throw new Error(`corrupt ${owner}: invalid subject`);
}

export function surveyToRow(s: Survey): ScoutSurveyTable {
  return {
    id: s.id,
    task_id: s.taskId,
    project_id: s.projectId,
    ...subjectToColumns(s.subject),
    dispatcher: s.dispatcher,
    task: s.task,
    ...stateToColumns(s.state),
    version: s.version,
    opened_at: s.openedAt.getTime(),
  };
}

export function rowToSurvey(row: ScoutSurveyTable, findings: readonly ScoutFinding[]): Survey {
  const owner = `scout survey ${row.id}`;
  return {
    id: storedId("session", owner, row.id),
    taskId: row.task_id,
    projectId: storedId("project", owner, row.project_id),
    subject: rowToSubject(row),
    dispatcher: storedId("session", owner, row.dispatcher),
    task: row.task,
    findings,
    state: rowToState(row),
    version: row.version,
    openedAt: new Date(row.opened_at),
  };
}
