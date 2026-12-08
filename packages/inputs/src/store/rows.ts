import type { Selectable } from "kysely";
import {
  isOneOf,
  type ChangeId,
  type DeliverResult,
  type InputId,
  type ProjectId,
  type SessionId,
} from "@livespec/contracts";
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

export function rowToInput(row: Selectable<InputsTable>): Input {
  if (!isOneOf(INPUT_CLASSES, row.class)) {
    throw new Error(`corrupt input ${row.id}: unknown class ${row.class}`);
  }
  if (!isOneOf(INPUT_STATES, row.state)) {
    throw new Error(`corrupt input ${row.id}: unknown state ${row.state}`);
  }
  return {
    id: row.id as InputId,
    projectId: row.project_id as ProjectId,
    sessionId: row.session_id as SessionId,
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
  const base = { kind: row.kind, sessionId: row.session_id as SessionId, at: new Date(row.at) };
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
    ...(row.change_id === null ? {} : { changeId: row.change_id as ChangeId }),
    ...(row.input_id === null ? {} : { inputId: row.input_id as InputId }),
  };
}

export function parseEvidence(owner: string, text: string): readonly string[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = undefined;
  }
  if (!Array.isArray(raw) || !raw.every((x) => typeof x === "string")) {
    throw new Error(`corrupt routing ${owner}: evidence is not a string list`);
  }
  return raw;
}
