import { isOneOf, PHASE_KINDS, PRIORITIES } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import {
  ACTORS,
  STEP_KINDS,
  type Change,
  type ChangeDocument,
  type ChangeState,
  type ContextPackage,
  type TimelineStep,
} from "../domain/change.ts";
import * as v from "valibot";
import type { ChangeDocumentTable, ChangeStepTable, ChangeTable } from "./schema.ts";

function corrupt(id: string, what: string): never {
  throw new Error(`corrupt ${what} for change ${id}`);
}

const Int = v.pipe(v.number(), v.integer());
const PinSchema = v.object({ packId: v.string(), versionId: v.string(), number: Int });
const PositionSchema = v.object({
  phaseId: v.string(),
  kind: v.picklist(PHASE_KINDS),
  iteration: Int,
});
const StateSchema = v.variant("stage", [
  v.object({ stage: v.literal("not-started") }),
  v.object({
    stage: v.literal("started"),
    pin: PinSchema,
    phase: PositionSchema,
    paused: v.boolean(),
    mainSessionOpened: v.optional(v.boolean()),
    /** Only in rows written before `mainSessionOpened`, as is `sessionGeneration`. */
    mainSession: v.optional(v.string()),
    sessionGeneration: v.optional(Int),
    startedAt: Int,
    changeIterations: Int,
    leftPlan: v.boolean(),
    phaseIterations: v.record(v.string(), Int),
  }),
  v.object({
    stage: v.literal("closed"),
    outcome: v.variant("kind", [
      v.object({ kind: v.literal("merged"), sha: v.string() }),
      v.object({ kind: v.literal("abandoned") }),
    ]),
    pin: v.optional(PinSchema),
    phase: v.optional(PositionSchema),
    startedAt: v.optional(Int),
    closedAt: Int,
  }),
]);
const ContextSchema = v.object({
  summary: v.string(),
  references: v.array(v.string()),
  notes: v.array(v.string()),
});

/** Dates are epoch milliseconds in storage. */
export function stateToJson(state: ChangeState): string {
  if (state.stage === "not-started") return JSON.stringify(state);
  if (state.stage === "started") {
    return JSON.stringify({ ...state, startedAt: state.startedAt.getTime() });
  }
  return JSON.stringify({
    ...state,
    ...(state.startedAt === undefined ? {} : { startedAt: state.startedAt.getTime() }),
    closedAt: state.closedAt.getTime(),
  });
}

export function parseState(id: string, text: string): ChangeState {
  const o = parseStoredJson(StateSchema, text, `change ${id} state`);
  if (o.stage === "not-started") return { stage: "not-started" };
  if (o.stage === "started") {
    return {
      stage: "started",
      pin: o.pin,
      phase: o.phase,
      paused: o.paused,
      mainSessionOpened: o.mainSessionOpened ?? o.mainSession !== undefined,
      startedAt: new Date(o.startedAt),
      changeIterations: o.changeIterations,
      leftPlan: o.leftPlan,
      phaseIterations: o.phaseIterations,
    };
  }
  return {
    stage: "closed",
    outcome: o.outcome,
    ...(o.pin === undefined ? {} : { pin: o.pin }),
    ...(o.phase === undefined ? {} : { phase: o.phase }),
    ...(o.startedAt === undefined ? {} : { startedAt: new Date(o.startedAt) }),
    closedAt: new Date(o.closedAt),
  };
}

function parseContext(id: string, text: string): ContextPackage {
  return parseStoredJson(ContextSchema, text, `change ${id} context`);
}

export function changeToRow(change: Change, key: string | undefined): ChangeTable {
  return {
    id: change.id,
    project_id: change.projectId,
    name: change.name,
    created_at: change.createdAt.getTime(),
    priority: change.priority,
    follow_up_of: change.followUpOf ?? null,
    shaping_id: change.shapingId ?? null,
    context: JSON.stringify(change.context),
    state: stateToJson(change.state),
    version: change.version,
    idempotency_key: key ?? null,
  };
}

export function rowToChange(row: ChangeTable, dependsOn: readonly string[]): Change {
  const owner = `change ${row.id}`;
  if (!isOneOf(PRIORITIES, row.priority)) return corrupt(row.id, "priority");
  return {
    id: storedId("change", owner, row.id),
    projectId: storedId("project", owner, row.project_id),
    name: row.name,
    createdAt: new Date(row.created_at),
    priority: row.priority,
    dependsOn: dependsOn.map((d) => storedId("change", owner, d)),
    ...(row.follow_up_of === null
      ? {}
      : { followUpOf: storedId("change", owner, row.follow_up_of) }),
    ...(row.shaping_id === null ? {} : { shapingId: storedId("shaping", owner, row.shaping_id) }),
    context: parseContext(row.id, row.context),
    state: parseState(row.id, row.state),
    version: row.version,
  };
}

export function documentToRow(document: ChangeDocument): ChangeDocumentTable {
  return {
    change_id: document.changeId,
    problem: document.problem ?? null,
    scope: document.scope ?? null,
    out_of_scope: document.outOfScope ?? null,
    design: document.design ?? null,
    version: document.version,
    updated_at: document.updatedAt.getTime(),
  };
}

export function rowToDocument(row: ChangeDocumentTable): ChangeDocument {
  return {
    changeId: storedId("change", `document of change ${row.change_id}`, row.change_id),
    ...(row.problem === null ? {} : { problem: row.problem }),
    ...(row.scope === null ? {} : { scope: row.scope }),
    ...(row.out_of_scope === null ? {} : { outOfScope: row.out_of_scope }),
    ...(row.design === null ? {} : { design: row.design }),
    version: row.version,
    updatedAt: new Date(row.updated_at),
  };
}

export function stepToRow(step: TimelineStep): ChangeStepTable {
  return {
    change_id: step.changeId,
    seq: step.seq,
    kind: step.kind,
    at: step.at.getTime(),
    actor: step.actor,
    phase_id: step.phaseId ?? null,
    phase_kind: step.phaseKind ?? null,
    iteration: step.iteration ?? null,
    reason: step.reason ?? null,
    detail: step.detail ?? null,
  };
}

export function rowToStep(row: ChangeStepTable): TimelineStep {
  const owner = `step ${row.seq} of change ${row.change_id}`;
  if (!isOneOf(STEP_KINDS, row.kind)) return corrupt(row.change_id, `${owner} kind`);
  if (!isOneOf(ACTORS, row.actor)) return corrupt(row.change_id, `${owner} actor`);
  if (row.phase_kind !== null && !isOneOf(PHASE_KINDS, row.phase_kind)) {
    return corrupt(row.change_id, `${owner} phase kind`);
  }
  return {
    changeId: storedId("change", owner, row.change_id),
    seq: row.seq,
    kind: row.kind,
    at: new Date(row.at),
    actor: row.actor,
    ...(row.phase_id === null ? {} : { phaseId: row.phase_id }),
    ...(row.phase_kind === null ? {} : { phaseKind: row.phase_kind }),
    ...(row.iteration === null ? {} : { iteration: row.iteration }),
    ...(row.reason === null ? {} : { reason: row.reason }),
    ...(row.detail === null ? {} : { detail: row.detail }),
  };
}
