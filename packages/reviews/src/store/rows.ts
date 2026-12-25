import { PHASE_KINDS } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import type {
  DecisionOption,
  Disposition,
  Finding,
  FindingDecision,
  FindingLocation,
  Route,
  Verdict,
} from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import type { ReviewFindingTable, ReviewRoundTable } from "./schema.ts";

const Str = v.string();
const Int = v.pipe(v.number(), v.integer());
const OPTIONS = ["fix-here", "new-change", "shaping", "skip"] as const;

const SEVERITIES = ["critical", "major", "minor", "nit"] as const;
const ROUND_STATES = ["open", "completed", "cancelled"] as const;
const CATEGORIES = ["defect", "decision", "out-of-scope", "lowered-standards"] as const;

const LocationSchema = v.variant("kind", [
  v.object({ kind: v.literal("file"), path: Str, line: v.exactOptional(Int) }),
  v.object({ kind: v.literal("reference"), ref: Str, version: v.exactOptional(Int) }),
]);
const RouteSchema = v.variant("kind", [
  v.object({ kind: v.literal("question") }),
  v.object({ kind: v.literal("follow-up") }),
  v.object({ kind: v.literal("reopen-unit"), unitId: Str }),
  v.object({ kind: v.literal("fix-here") }),
]);
const VerdictSchema = v.object({
  verdict: v.picklist(["confirmed", "refuted", "unclear"]),
  reason: Str,
  sessionId: Str,
  at: Str,
});
const RebuttalSchema = v.object({ evidence: Str, at: Str });
const DecisionSchema = v.object({
  n: Int,
  requestId: Str,
  reason: Str,
  changeName: Str,
  shapingTitle: Str,
  state: v.union([
    v.literal("pending"),
    v.literal("withdrawn"),
    v.object({ answered: v.picklist(OPTIONS), notes: v.exactOptional(Str) }),
  ]),
});
const BaseShape = { reason: Str, by: v.picklist(["agent", "user"]), at: Str };
const DispositionSchema = v.variant("kind", [
  v.object({
    ...BaseShape,
    kind: v.literal("fixed"),
    evidence: v.union([v.object({ commit: Str }), v.object({ ref: Str, version: Int })]),
  }),
  v.object({ ...BaseShape, kind: v.literal("rejected"), verification: v.exactOptional(Str) }),
  v.object({ ...BaseShape, kind: v.literal("moved-to-change"), changeId: Str }),
  v.object({ ...BaseShape, kind: v.literal("new-change"), changeId: Str }),
  v.object({ ...BaseShape, kind: v.literal("needs-shaping"), shapingId: Str }),
]);

export function roundToRow(round: Round): ReviewRoundTable {
  return {
    id: round.id,
    project_id: round.projectId,
    change_id: round.changeId,
    phase_id: round.phaseId,
    phase_kind: round.phaseKind,
    iteration: round.iteration,
    subject_unit_id: round.subject.kind === "unit" ? round.subject.unitId : null,
    persona: round.persona ?? null,
    number: round.number,
    reviewer_session: round.reviewerSession,
    advisory: round.advisory ? 1 : 0,
    head_sha: round.headSha,
    state: round.state,
    summary: round.summary ?? null,
    opened_at: round.openedAt.getTime(),
    completed_at: round.completedAt?.getTime() ?? null,
  };
}

export function rowToRound(row: ReviewRoundTable): Round {
  const owner = `review round ${row.id}`;
  const phaseKind = PHASE_KINDS.find((k) => k === row.phase_kind);
  if (phaseKind === undefined) throw new Error(`corrupt ${owner}: invalid phase kind`);
  const state = ROUND_STATES.find((x) => x === row.state);
  if (state === undefined) throw new Error(`corrupt ${owner}: invalid state`);
  if (!Number.isInteger(row.iteration)) throw new Error(`corrupt ${owner}: invalid iteration`);
  if (!Number.isInteger(row.number)) throw new Error(`corrupt ${owner}: invalid number`);
  return {
    id: storedId("review", owner, row.id),
    projectId: storedId("project", owner, row.project_id),
    changeId: storedId("change", owner, row.change_id),
    phaseId: row.phase_id,
    phaseKind,
    iteration: row.iteration,
    subject:
      row.subject_unit_id === null
        ? { kind: "change" }
        : { kind: "unit", unitId: storedId("unit", owner, row.subject_unit_id) },
    ...(row.persona === null ? {} : { persona: row.persona }),
    number: row.number,
    reviewerSession: storedId("session", owner, row.reviewer_session),
    advisory: row.advisory !== 0,
    headSha: row.head_sha,
    state,
    ...(row.summary === null ? {} : { summary: row.summary }),
    openedAt: new Date(row.opened_at),
    ...(row.completed_at === null ? {} : { completedAt: new Date(row.completed_at) }),
  };
}

/** The change or shaping a disposition hands the finding to. */
function targetOf(d: Disposition | undefined): string | null {
  if (d === undefined) return null;
  if (d.kind === "moved-to-change" || d.kind === "new-change") return d.changeId;
  if (d.kind === "needs-shaping") return d.shapingId;
  return null;
}

export function findingToRow(finding: Finding, projectId: string): ReviewFindingTable {
  return {
    id: finding.id,
    round_id: finding.roundId,
    change_id: finding.changeId,
    project_id: projectId,
    severity: finding.severity,
    category: finding.category,
    title: finding.title,
    location: JSON.stringify(finding.location),
    evidence: finding.evidence,
    fix: finding.fix,
    route: JSON.stringify(finding.route),
    item_version: finding.itemVersion,
    verdicts: JSON.stringify(finding.verdicts),
    rebuttals: JSON.stringify(finding.rebuttals),
    decisions: JSON.stringify(finding.decisions),
    choice: finding.choice ?? null,
    disposition: finding.disposition === undefined ? null : JSON.stringify(finding.disposition),
    disposition_kind: finding.disposition?.kind ?? null,
    target_id: targetOf(finding.disposition),
  };
}

function routeOf(owner: string, r: v.InferOutput<typeof RouteSchema>): Route {
  return r.kind === "reopen-unit"
    ? { kind: "reopen-unit", unitId: storedId("unit", owner, r.unitId) }
    : r;
}

function decisionOf(owner: string, d: v.InferOutput<typeof DecisionSchema>): FindingDecision {
  const state: FindingDecision["state"] =
    typeof d.state === "string"
      ? d.state
      : {
          answered: d.state.answered satisfies DecisionOption,
          ...(d.state.notes === undefined ? {} : { notes: d.state.notes }),
        };
  return { ...d, requestId: storedId("request", owner, d.requestId), state };
}

function dispositionOf(owner: string, d: v.InferOutput<typeof DispositionSchema>): Disposition {
  if (d.kind === "moved-to-change" || d.kind === "new-change") {
    return { ...d, changeId: storedId("change", owner, d.changeId) };
  }
  if (d.kind === "needs-shaping") {
    return { ...d, shapingId: storedId("shaping", owner, d.shapingId) };
  }
  return d;
}

export function rowToFinding(row: ReviewFindingTable): Finding {
  const owner = `review finding ${row.id}`;
  const location: FindingLocation = parseStoredJson(LocationSchema, row.location, owner);
  const verdicts: Verdict[] = parseStoredJson(v.array(VerdictSchema), row.verdicts, owner).map(
    (x) => ({ ...x, sessionId: storedId("session", owner, x.sessionId) }),
  );
  const choice = OPTIONS.find((o) => o === row.choice);
  if (row.choice !== null && choice === undefined) {
    throw new Error(`corrupt ${owner}: invalid choice`);
  }
  const severity = SEVERITIES.find((x) => x === row.severity);
  if (severity === undefined) throw new Error(`corrupt ${owner}: invalid severity`);
  const category = CATEGORIES.find((x) => x === row.category);
  if (category === undefined) throw new Error(`corrupt ${owner}: invalid category`);
  return {
    id: storedId("finding", owner, row.id),
    roundId: storedId("review", owner, row.round_id),
    changeId: storedId("change", owner, row.change_id),
    severity,
    category,
    title: row.title,
    location,
    evidence: row.evidence,
    fix: row.fix,
    route: routeOf(owner, parseStoredJson(RouteSchema, row.route, owner)),
    itemVersion: row.item_version,
    verdicts,
    rebuttals: parseStoredJson(v.array(RebuttalSchema), row.rebuttals, owner),
    decisions: parseStoredJson(v.array(DecisionSchema), row.decisions, owner).map((d) =>
      decisionOf(owner, d),
    ),
    ...(choice === undefined ? {} : { choice }),
    ...(row.disposition === null
      ? {}
      : {
          disposition: dispositionOf(
            owner,
            parseStoredJson(DispositionSchema, row.disposition, owner),
          ),
        }),
  };
}
