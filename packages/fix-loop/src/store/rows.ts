import { parseId, type Id, type IdKind } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import type { Attempt } from "../domain/attempt.ts";
import { STOP_REQUESTS, type Build, type BuildState } from "../domain/build.ts";
import type { ReviewDispatch } from "../domain/review-dispatch.ts";
import type { FixLoopAttemptTable, FixLoopBuildTable, FixLoopReviewTable } from "./schema.ts";

const Str = v.string();
const Int = v.pipe(v.number(), v.integer());
const Time = v.pipe(
  Int,
  v.transform((ms) => new Date(ms)),
);
const idSchema = <K extends IdKind>(kind: K) =>
  v.custom<Id<K>>((x) => typeof x === "string" && parseId(kind, x).ok, `invalid ${kind} id`);

const Counters = v.object({
  replaced: Int,
  sentBack: Int,
  reminded: v.boolean(),
  asked: v.boolean(),
});
const Stop = v.picklist(STOP_REQUESTS);
const active = { round: Int, counters: Counters, stop: v.exactOptional(Stop) };

const StateSchema = v.variant("kind", [
  v.object({ kind: v.literal("starting"), ...active }),
  v.object({
    kind: v.literal("building"),
    ...active,
    sessionId: idSchema("session"),
    taskId: Str,
    reported: v.boolean(),
  }),
  v.object({
    kind: v.literal("finishing"),
    ...active,
    sessionId: v.exactOptional(idSchema("session")),
    taskId: v.exactOptional(Str),
    startSeq: Int,
  }),
  v.object({
    kind: v.literal("ended"),
    round: Int,
    outcome: v.picklist(["green", "stuck"]),
    at: Time,
  }),
  v.object({ kind: v.literal("halted"), round: Int, reason: Str, at: Time }),
]);

const ReleaseSchema = v.object({ taskId: Str, how: v.picklist(["close", "rest"]) });

const ReportSchema = v.object({ notes: Str, discoveries: v.array(Str), testsRun: v.array(Str) });

const SubjectSchema = v.variant("kind", [
  v.object({ kind: v.literal("change") }),
  v.object({ kind: v.literal("unit"), unitId: idSchema("unit") }),
]);

const WorkSchema = v.variant("kind", [
  v.object({
    kind: v.literal("reviewer"),
    roundId: v.exactOptional(idSchema("review")),
    subject: SubjectSchema,
    persona: v.exactOptional(v.picklist(["security", "performance", "ui"])),
  }),
  v.object({
    kind: v.literal("verifier"),
    findingIds: v.array(idSchema("finding")),
    headSha: v.exactOptional(Str),
  }),
]);

const ReviewStateSchema = v.variant("kind", [
  v.object({ kind: v.literal("opening") }),
  v.object({ kind: v.literal("running"), reminded: v.boolean() }),
  v.object({ kind: v.literal("ended"), at: Time }),
  v.object({ kind: v.literal("cancelled"), reason: Str, at: Time }),
]);

const BlockedSchema = v.picklist(["no-model", "no-sandbox"]);

/** JSON text of a state, its `at` time as epoch milliseconds. */
const stateJson = (state: BuildState | ReviewDispatch["state"]): string =>
  JSON.stringify("at" in state ? { ...state, at: state.at.getTime() } : state);

export function buildToRow(b: Build): FixLoopBuildTable {
  return {
    unit_id: b.unitId,
    change_id: b.changeId,
    project_id: b.projectId,
    run: b.run,
    budget_from: b.budgetFrom,
    digest: b.digest,
    dispatched_at: b.dispatchedAt.getTime(),
    state_kind: b.state.kind,
    state: stateJson(b.state),
    release: b.release === undefined ? null : JSON.stringify(b.release),
    settled: b.settled ? 1 : 0,
  };
}

export function rowToBuild(row: FixLoopBuildTable): Build {
  const owner = `fix loop build ${row.unit_id}`;
  return {
    unitId: storedId("unit", owner, row.unit_id),
    changeId: storedId("change", owner, row.change_id),
    projectId: storedId("project", owner, row.project_id),
    run: row.run,
    budgetFrom: row.budget_from,
    digest: row.digest,
    dispatchedAt: new Date(row.dispatched_at),
    state: parseStoredJson(StateSchema, row.state, owner),
    ...(row.release === null
      ? {}
      : { release: parseStoredJson(ReleaseSchema, row.release, owner) }),
    settled: row.settled === 1,
  };
}

export function attemptToRow(a: Attempt): FixLoopAttemptTable {
  return {
    unit_id: a.unitId,
    budget_from: a.budgetFrom,
    round: a.round,
    session_id: a.sessionId,
    change_id: a.changeId,
    task_id: a.taskId,
    opened_at: a.openedAt.getTime(),
    report: a.report === undefined ? null : JSON.stringify(a.report),
  };
}

export function rowToAttempt(row: FixLoopAttemptTable): Attempt {
  const owner = `fix loop attempt ${row.unit_id}/${row.budget_from}/${row.round}/${row.session_id}`;
  return {
    unitId: storedId("unit", owner, row.unit_id),
    changeId: storedId("change", owner, row.change_id),
    budgetFrom: row.budget_from,
    round: row.round,
    sessionId: storedId("session", owner, row.session_id),
    taskId: row.task_id,
    openedAt: new Date(row.opened_at),
    ...(row.report === null ? {} : { report: parseStoredJson(ReportSchema, row.report, owner) }),
  };
}

export function reviewToRow(d: ReviewDispatch): FixLoopReviewTable {
  return {
    session_id: d.sessionId,
    task_id: d.taskId,
    change_id: d.changeId,
    project_id: d.projectId,
    phase_id: d.phaseId,
    iteration: d.iteration,
    opened_at: d.openedAt.getTime(),
    blocked: d.blocked ?? null,
    work: JSON.stringify(d.work),
    round_id: d.work.kind === "reviewer" ? (d.work.roundId ?? null) : null,
    state_kind: d.state.kind,
    state: stateJson(d.state),
  };
}

export function rowToReview(row: FixLoopReviewTable): ReviewDispatch {
  const owner = `fix loop review ${row.session_id}`;
  const blocked = v.safeParse(v.nullable(BlockedSchema), row.blocked);
  if (!blocked.success) throw new Error(`corrupt ${owner}: invalid blocked reason`);
  return {
    sessionId: storedId("session", owner, row.session_id),
    taskId: row.task_id,
    changeId: storedId("change", owner, row.change_id),
    projectId: storedId("project", owner, row.project_id),
    phaseId: row.phase_id,
    iteration: row.iteration,
    openedAt: new Date(row.opened_at),
    ...(blocked.output === null ? {} : { blocked: blocked.output }),
    work: parseStoredJson(WorkSchema, row.work, owner),
    state: parseStoredJson(ReviewStateSchema, row.state, owner),
  };
}
