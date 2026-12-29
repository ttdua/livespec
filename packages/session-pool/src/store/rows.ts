import {
  EFFORTS,
  EFFORT_TRIGGER_KINDS,
  PHASE_KINDS,
  PRIORITIES,
  SESSION_ROLES,
  isOneOf,
  type ModelRef,
  type WorkBrief,
} from "@livespec/contracts";
import type { Work } from "@livespec/decider";
import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import { TURN_STATES, type TurnRecord } from "../domain/turn-record.ts";
import {
  ACTIVITY_KINDS,
  POOL_SESSION_STATES,
  type ActivityRow,
  type SessionSubject,
} from "../domain/values.ts";
import type { SessionRecord, StoredTrigger } from "./records.ts";
import type { ToolDetail, ToolSummary } from "../domain/tool-detail.ts";
import type { Selectable } from "kysely";
import type {
  SessionActivityTable,
  SessionEffortTriggersTable,
  SessionsTable,
  SessionTurnsTable,
} from "./schema.ts";

const WORK_KINDS = ["shaping", "main", "scout", "implementer", "reviewer", "verifier"] as const;

/** The stored `work` was written from a typed `Work`; only its discriminant is checked on read. */
const workSchema = v.custom<Work>(
  (x) => typeof x === "object" && x !== null && "kind" in x && isOneOf(WORK_KINDS, x.kind),
  "invalid work",
);

const packSchema = v.object({ versionId: v.string(), phaseId: v.string() });

const modelSchema = v.object({ agentId: v.string(), modelId: v.string() });
const triedModelsSchema = v.array(modelSchema);
const pinSchema = v.object({ model: v.exactOptional(modelSchema), effort: v.picklist(EFFORTS) });

const modelOf = (owner: string, m: v.InferOutput<typeof modelSchema>): ModelRef => ({
  agentId: storedId("agent", owner, m.agentId),
  modelId: m.modelId,
});

/** The columns a row written before they existed holds as null. */
function dispatchFactsOf(
  owner: string,
  r: Selectable<SessionsTable>,
): Pick<SessionRecord, "unitId" | "attempt" | "triedModels" | "pin"> {
  const tried =
    r.tried_models === null
      ? []
      : parseStoredJson(triedModelsSchema, r.tried_models, `${owner} tried models`);
  const pin = r.pin === null ? null : parseStoredJson(pinSchema, r.pin, `${owner} pin`);
  return {
    unitId: r.unit_id === null ? null : storedId("unit", owner, r.unit_id),
    attempt: r.attempt ?? 1,
    triedModels: tried.map((m) => modelOf(owner, m)),
    pin:
      pin === null
        ? null
        : {
            effort: pin.effort,
            ...(pin.model === undefined ? {} : { model: modelOf(owner, pin.model) }),
          },
  };
}

const textList = v.array(v.string());
const optionalText = v.exactOptional(v.string());
const optionalList = v.exactOptional(textList);
const size = v.picklist(["small", "medium", "large"]);
const persona = v.picklist(["security", "performance", "ui"]);

/** Unknown keys are dropped: a brief written by a newer version must still read after a rollback. */
const workBriefSchema: v.GenericSchema<unknown, WorkBrief> = v.variant("kind", [
  v.object({
    kind: v.literal("change-main"),
    name: optionalText,
    summary: optionalText,
    references: optionalList,
    notes: optionalList,
    truncated: v.exactOptional(v.literal(true)),
  }),
  v.object({
    kind: v.literal("shaping"),
    title: optionalText,
    sources: v.exactOptional(v.array(v.object({ title: v.string(), body: v.string() }))),
    related: optionalList,
    truncated: v.exactOptional(v.literal(true)),
  }),
  v.object({
    kind: v.literal("implementer"),
    title: optionalText,
    description: optionalText,
    acceptance: optionalList,
    files: optionalList,
    lastFailure: optionalText,
    truncated: v.exactOptional(v.literal(true)),
  }),
  v.object({
    kind: v.literal("reviewer"),
    persona: v.exactOptional(persona),
    diff: v.exactOptional(v.object({ files: size, lines: size })),
    summary: optionalText,
    truncated: v.exactOptional(v.literal(true)),
  }),
  v.object({
    kind: v.literal("verifier"),
    target: optionalText,
    scope: optionalText,
    truncated: v.exactOptional(v.literal(true)),
  }),
  v.object({
    kind: v.literal("scout"),
    question: optionalText,
    scope: optionalText,
    truncated: v.exactOptional(v.literal(true)),
  }),
]);

const toolSummarySchema: v.GenericSchema<unknown, ToolSummary> = v.object({
  files: v.array(v.object({ path: v.string(), added: v.number(), removed: v.number() })),
  omittedDiffs: v.number(),
  outputBytes: v.number(),
  cut: v.boolean(),
});

const toolDetailSchema: v.GenericSchema<unknown, ToolDetail> = v.object({
  diffs: v.array(
    v.object({ path: v.string(), oldText: optionalText, newText: v.string(), cut: v.boolean() }),
  ),
  omittedDiffs: v.number(),
  output: v.exactOptional(v.object({ text: v.string(), cut: v.boolean() })),
});

const iso = (d: Date): string => d.toISOString();
const date = (owner: string, text: string): Date => {
  const d = new Date(text);
  if (Number.isNaN(d.getTime())) throw new Error(`corrupt ${owner}: invalid time`);
  return d;
};

function subjectOf(owner: string, r: Selectable<SessionsTable>): SessionSubject {
  if (r.subject_kind === "change") {
    return { kind: "change", id: storedId("change", owner, r.subject_id) };
  }
  if (r.subject_kind === "shaping") {
    return { kind: "shaping", id: storedId("shaping", owner, r.subject_id) };
  }
  throw new Error(`corrupt ${owner}: invalid subject kind`);
}

function pick<const T extends readonly string[]>(
  values: T,
  owner: string,
  what: string,
  raw: string,
): T[number] {
  if (!isOneOf(values, raw)) throw new Error(`corrupt ${owner}: invalid ${what}`);
  return raw;
}

export function rowToSession(r: Selectable<SessionsTable>): SessionRecord {
  const owner = `session ${r.id}`;
  const agentId = r.agent_id === null ? null : storedId("agent", owner, r.agent_id);
  return {
    id: storedId("session", owner, r.id),
    projectId: storedId("project", owner, r.project_id),
    subject: subjectOf(owner, r),
    role: pick(SESSION_ROLES, owner, "role", r.role),
    generation: r.generation,
    taskId: r.task_id,
    roleKey: r.role_key,
    cwd: r.cwd,
    work: parseStoredJson(workSchema, r.work, `${owner} work`),
    phaseKind: r.phase_kind === null ? null : pick(PHASE_KINDS, owner, "phase kind", r.phase_kind),
    pack: r.pack === null ? null : parseStoredJson(packSchema, r.pack, `${owner} pack`),
    ...(r.brief === null
      ? {}
      : { brief: parseStoredJson(workBriefSchema, r.brief, `${owner} brief`) }),
    ...dispatchFactsOf(owner, r),
    decisionId: r.decision_id,
    priority: pick(PRIORITIES, owner, "priority", r.priority),
    paused: r.paused !== 0,
    agentId,
    model: agentId === null || r.model_id === null ? null : { agentId, modelId: r.model_id },
    effort: r.effort === null ? null : pick(EFFORTS, owner, "effort", r.effort),
    agentSessionId: r.agent_session_id,
    state: pick(POOL_SESSION_STATES, owner, "state", r.state),
    warmUntil: r.warm_until === null ? null : date(owner, r.warm_until),
    activityVersion: r.activity_version,
    createdAt: date(owner, r.created_at),
    endedAt: r.ended_at === null ? null : date(owner, r.ended_at),
    endReason: r.end_reason,
    holdAfter: r.hold_after,
  };
}

export function rowToActivity(r: Omit<SessionActivityTable, "detail">): ActivityRow {
  const owner = `activity ${r.session_id}/${r.seq}`;
  return {
    seq: r.seq,
    kind: pick(ACTIVITY_KINDS, owner, "kind", r.kind),
    text: r.text,
    at: date(owner, r.at),
    ...(r.summary === null
      ? {}
      : { summary: parseStoredJson(toolSummarySchema, r.summary, `${owner} summary`) }),
  };
}

export function detailOf(owner: string, json: string): ToolDetail {
  return parseStoredJson(toolDetailSchema, json, `${owner} detail`);
}

export function rowToTurn(r: SessionTurnsTable): TurnRecord {
  const owner = `turn ${r.session_id}/${r.seq}`;
  return {
    seq: r.seq,
    state: pick(TURN_STATES, owner, "state", r.state),
    toolCalls: r.tool_calls,
    failedToolCalls: r.failed_tool_calls,
    at: date(owner, r.at),
  };
}

const OUTCOMES = ["changed", "kept", "failed"] as const;

export function rowToTrigger(r: SessionEffortTriggersTable): StoredTrigger {
  const owner = `trigger ${r.input_id}`;
  return {
    inputId: storedId("input", owner, r.input_id),
    sessionId: storedId("session", owner, r.session_id),
    trigger: { kind: pick(EFFORT_TRIGGER_KINDS, owner, "kind", r.kind), id: r.trigger_id },
    outcome: r.outcome === null ? null : pick(OUTCOMES, owner, "outcome", r.outcome),
    decisionId: r.decision_id,
    decidedAt: r.decided_at === null ? null : date(owner, r.decided_at),
  };
}

export const toIso = iso;
