import type { Selectable } from "kysely";
import * as v from "valibot";
import { isOneOf, type DeliverResult } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import {
  INPUT_CLASSES,
  INPUT_STATES,
  ROUTING_DECISIONS,
  type Input,
  type InputTransition,
  type Routing,
} from "../domain/values.ts";
import type { InputTransitionsTable, InputsTable, RoutingRecordsTable } from "./schema.ts";

const TRANSITION_KINDS = [...INPUT_STATES, "transferred", "requeued"] as const;
const DELIVER_RESULTS = ["started", "steered"] as const satisfies readonly DeliverResult[];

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
    position: row.position,
    enqueuedAt: new Date(row.enqueued_at),
    ...(row.ack_line === null ? {} : { ackLine: row.ack_line }),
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

type RoutingColumns = Pick<RoutingRecordsTable, "decision" | "change_id" | "input_id" | "issues">;

export function routingToColumns(r: Routing): RoutingColumns {
  return {
    decision: r.decision,
    change_id: r.changeId ?? null,
    input_id: r.inputId ?? null,
    issues: r.issues === undefined ? null : JSON.stringify(r.issues),
  };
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
    ...(row.issues === null
      ? {}
      : { issues: parseStoredJson(issuesJson, row.issues, `routing ${owner}: issues`) }),
  };
}

const issuesJson = v.array(v.number());

const evidenceJson = v.array(v.string());

export function parseEvidence(owner: string, text: string): readonly string[] {
  return parseStoredJson(evidenceJson, text, `routing ${owner}: evidence`);
}
