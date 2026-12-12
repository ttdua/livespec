import { idOf, isOneOf, PHASE_KINDS, PRIORITIES } from "@livespec/contracts";
import {
  ACTORS,
  STEP_KINDS,
  type Change,
  type ChangeState,
  type ContextPackage,
  type TimelineStep,
} from "../domain/change.ts";
import * as v from "valibot";
import type { ChangeStepTable, ChangeTable } from "./schema.ts";

function corrupt(id: string, what: string): never {
  throw new Error(`corrupt ${what} for change ${id}`);
}

function parseJson(id: string, what: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return corrupt(id, what);
  }
}

/** Validates stored JSON; a mismatch is corruption of `what`, named by change id. */
function parseStored<const S extends v.GenericSchema>(
  schema: S,
  id: string,
  what: string,
  text: string,
): v.InferOutput<S> {
  const result = v.safeParse(schema, parseJson(id, what, text));
  return result.success ? result.output : corrupt(id, what);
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
    mainSession: v.optional(v.string()),
    sessionGeneration: Int,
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
  const o = parseStored(StateSchema, id, "state", text);
  if (o.stage === "not-started") return { stage: "not-started" };
  if (o.stage === "started") {
    return {
      stage: "started",
      pin: o.pin,
      phase: o.phase,
      paused: o.paused,
      ...(o.mainSession === undefined ? {} : { mainSession: idOf("session", o.mainSession) }),
      sessionGeneration: o.sessionGeneration,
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
  return parseStored(ContextSchema, id, "context", text);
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
  if (!isOneOf(PRIORITIES, row.priority)) return corrupt(row.id, "priority");
  return {
    id: idOf("change", row.id),
    projectId: idOf("project", row.project_id),
    name: row.name,
    createdAt: new Date(row.created_at),
    priority: row.priority,
    dependsOn: dependsOn.map((d) => idOf("change", d)),
    ...(row.follow_up_of === null ? {} : { followUpOf: idOf("change", row.follow_up_of) }),
    ...(row.shaping_id === null ? {} : { shapingId: idOf("shaping", row.shaping_id) }),
    context: parseContext(row.id, row.context),
    state: parseState(row.id, row.state),
    version: row.version,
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
    changeId: idOf("change", row.change_id),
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
