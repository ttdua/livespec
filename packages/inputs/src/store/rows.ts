import type { Selectable } from "kysely";
import * as v from "valibot";
import { isOneOf, parseId, type DeliverResult, type IdKind, type Id } from "@livespec/contracts";
import {
  INPUT_CLASSES,
  INPUT_STATES,
  ROUTING_DECISIONS,
  type Input,
  type InputTransition,
  type Routing,
} from "../domain/values.ts";
import type { InputTransitionsTable, InputsTable, RoutingRecordsTable } from "./schema.ts";

const TRANSITION_KINDS = [...INPUT_STATES, "transferred"] as const;
const DELIVER_RESULTS = ["started", "steered"] as const satisfies readonly DeliverResult[];

/** Reads a stored id; an invalid one means the row is corrupt. */
export function storedId<K extends IdKind>(kind: K, owner: string, raw: string): Id<K> {
  const parsed = parseId(kind, raw);
  if (!parsed.ok) throw new Error(`corrupt ${owner}: invalid ${kind} id`);
  return parsed.value;
}

export function rowToInput(row: Selectable<InputsTable>): Input {
  if (!isOneOf(INPUT_CLASSES, row.class)) {
    throw new Error(`corrupt input ${row.id}: unknown class ${row.class}`);
  }
  if (!isOneOf(INPUT_STATES, row.state)) {
    throw new Error(`corrupt input ${row.id}: unknown state ${row.state}`);
  }
  return {
    id: storedId("input", `input ${row.id}`, row.id),
    projectId: storedId("project", `input ${row.id}`, row.project_id),
    sessionId: storedId("session", `input ${row.id}`, row.session_id),
    class: row.class,
    text: row.text,
    idempotencyKey: row.idempotency_key,
    state: row.state,
    position: Number(row.position),
    enqueuedAt: new Date(row.enqueued_at),
  };
}

export function rowToTransition(row: InputTransitionsTable): InputTransition {
  if (!isOneOf(TRANSITION_KINDS, row.kind)) {
    throw new Error(`corrupt input ${row.input_id}: unknown transition kind ${row.kind}`);
  }
  const base = {
    kind: row.kind,
    sessionId: storedId("session", `input ${row.input_id}`, row.session_id),
    at: new Date(row.at),
  };
  if (row.delivery === null) return base;
  if (!isOneOf(DELIVER_RESULTS, row.delivery)) {
    throw new Error(`corrupt input ${row.input_id}: unknown delivery ${row.delivery}`);
  }
  return { ...base, delivery: row.delivery };
}

type RoutingColumns = Pick<RoutingRecordsTable, "decision" | "change_id" | "input_id">;

export function routingToColumns(r: Routing): RoutingColumns {
  return { decision: r.decision, change_id: r.changeId ?? null, input_id: r.inputId ?? null };
}

export function columnsToRouting(owner: string, row: RoutingColumns): Routing {
  if (!isOneOf(ROUTING_DECISIONS, row.decision)) {
    throw new Error(`corrupt routing ${owner}: unknown decision ${row.decision}`);
  }
  return {
    decision: row.decision,
    ...(row.change_id === null
      ? {}
      : { changeId: storedId("change", `routing ${owner}`, row.change_id) }),
    ...(row.input_id === null
      ? {}
      : { inputId: storedId("input", `routing ${owner}`, row.input_id) }),
  };
}

const evidenceJson = v.pipe(v.string(), v.parseJson(), v.array(v.string()));

export function parseEvidence(owner: string, text: string): readonly string[] {
  const parsed = v.safeParse(evidenceJson, text);
  if (!parsed.success) throw new Error(`corrupt routing ${owner}: evidence is not a string list`);
  return parsed.output;
}
