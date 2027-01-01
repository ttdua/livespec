import { isOneOf, PHASE_KINDS, REQUEST_KINDS } from "@livespec/contracts";
import { REFERENCE_KINDS } from "@livespec/references";
import { parseStoredJson, storedId } from "@livespec/store";
import * as v from "valibot";
import type {
  InlineComment,
  Request,
  RequestContent,
  RequestOrigin,
  RequestRound,
  RequestState,
  RequestSubject,
  ThreadMessage,
} from "../domain/request.ts";
import type { RequestMessageTable, RequestRoundTable, RequestTable } from "./schema.ts";

const Int = v.pipe(v.number(), v.integer());
const ReferenceSchema = v.object({
  kind: v.picklist(REFERENCE_KINDS),
  id: v.string(),
  version: Int,
});
const ContentSchema = v.object({
  ask: v.string(),
  whyNow: v.string(),
  evidence: v.array(ReferenceSchema),
  options: v.array(
    v.object({
      id: v.string(),
      label: v.string(),
      consequence: v.string(),
      recommended: v.boolean(),
      requiresNotes: v.exactOptional(v.boolean()),
    }),
  ),
  ifNotAnswered: v.object({ blocking: v.boolean(), onLater: v.string() }),
  briefing: v.array(v.object({ text: v.string(), evidence: v.array(ReferenceSchema) })),
  allowOwnAnswer: v.boolean(),
});
const CommentsSchema = v.array(
  v.object({ target: v.string(), text: v.string(), label: v.exactOptional(v.string()) }),
);
const OriginSchema = v.object({
  phaseId: v.optional(v.string()),
  phaseKind: v.optional(v.picklist(PHASE_KINDS)),
  iteration: v.optional(Int),
  unitId: v.optional(v.string()),
  attempt: v.optional(Int),
  sessionId: v.optional(v.string()),
});
const StateSchema = v.variant("stage", [
  v.object({ stage: v.literal("open"), awaitingRevision: v.boolean() }),
  v.object({
    stage: v.literal("answered"),
    answer: v.object({
      optionId: v.string(),
      ownAnswer: v.optional(v.string()),
      notes: v.string(),
      comments: CommentsSchema,
      at: Int,
      actor: v.literal("user"),
    }),
  }),
  v.object({ stage: v.literal("withdrawn"), reason: v.string(), at: Int }),
  v.object({ stage: v.literal("changes-requested"), at: Int }),
]);

const corrupt = (id: string, what: string): never => {
  throw new Error(`corrupt ${what} for request ${id}`);
};

function stateToJson(state: RequestState): string {
  if (state.stage === "open") return JSON.stringify(state);
  if (state.stage === "answered") {
    return JSON.stringify({ ...state, answer: { ...state.answer, at: state.answer.at.getTime() } });
  }
  return JSON.stringify({ ...state, at: state.at.getTime() });
}

function parseState(id: string, text: string): RequestState {
  const o = parseStoredJson(StateSchema, text, `request ${id} state`);
  if (o.stage === "open") return o;
  if (o.stage === "answered") {
    const { ownAnswer, ...rest } = o.answer;
    return {
      stage: "answered",
      answer: {
        ...rest,
        ...(ownAnswer === undefined ? {} : { ownAnswer }),
        at: new Date(o.answer.at),
      },
    };
  }
  if (o.stage === "withdrawn") {
    return { stage: "withdrawn", reason: o.reason, at: new Date(o.at) };
  }
  return { stage: "changes-requested", at: new Date(o.at) };
}

const parseContent = (id: string, text: string): RequestContent =>
  parseStoredJson(ContentSchema, text, `request ${id} content`);

function parseOrigin(id: string, text: string): RequestOrigin {
  const o = parseStoredJson(OriginSchema, text, `request ${id} origin`);
  const owner = `request ${id}`;
  return {
    ...(o.phaseId === undefined ? {} : { phaseId: o.phaseId }),
    ...(o.phaseKind === undefined ? {} : { phaseKind: o.phaseKind }),
    ...(o.iteration === undefined ? {} : { iteration: o.iteration }),
    ...(o.unitId === undefined ? {} : { unitId: storedId("unit", owner, o.unitId) }),
    ...(o.attempt === undefined ? {} : { attempt: o.attempt }),
    ...(o.sessionId === undefined ? {} : { sessionId: storedId("session", owner, o.sessionId) }),
  };
}

export function requestToRow(request: Request, key: string | undefined): RequestTable {
  const { subject, origin } = request;
  const isOpen = request.state.stage === "open";
  return {
    id: request.id,
    project_id: request.projectId,
    kind: request.kind,
    subject_kind: subject.kind,
    change_id: subject.kind === "change" ? subject.changeId : null,
    unit_id: subject.kind === "change" ? (subject.unitId ?? null) : null,
    shaping_id: subject.kind === "shaping" ? subject.shapingId : null,
    origin: JSON.stringify(origin),
    phase_id: origin.phaseId ?? null,
    iteration: origin.iteration ?? null,
    asker: request.asker ?? null,
    content: JSON.stringify(request.content),
    state: stateToJson(request.state),
    is_open: isOpen ? 1 : 0,
    awaiting_revision: request.state.stage === "open" && request.state.awaitingRevision ? 1 : 0,
    blocking: request.content.ifNotAnswered.blocking ? 1 : 0,
    round: request.round,
    revision: request.revision,
    version: request.version,
    opened_at: request.openedAt.getTime(),
    idempotency_key: key ?? null,
  };
}

export function rowToRequest(row: RequestTable): Request {
  const owner = `request ${row.id}`;
  if (!isOneOf(REQUEST_KINDS, row.kind)) return corrupt(row.id, "kind");
  let subject: RequestSubject;
  if (row.subject_kind === "change" && row.change_id !== null) {
    subject = {
      kind: "change",
      changeId: storedId("change", owner, row.change_id),
      ...(row.unit_id === null ? {} : { unitId: storedId("unit", owner, row.unit_id) }),
    };
  } else if (row.subject_kind === "shaping" && row.shaping_id !== null) {
    subject = { kind: "shaping", shapingId: storedId("shaping", owner, row.shaping_id) };
  } else {
    return corrupt(row.id, "subject");
  }
  return {
    id: storedId("request", owner, row.id),
    projectId: storedId("project", owner, row.project_id),
    kind: row.kind,
    subject,
    origin: parseOrigin(row.id, row.origin),
    ...(row.asker === null ? {} : { asker: storedId("session", owner, row.asker) }),
    content: parseContent(row.id, row.content),
    state: parseState(row.id, row.state),
    round: row.round,
    revision: row.revision,
    version: row.version,
    openedAt: new Date(row.opened_at),
  };
}

export function roundToRow(requestId: string, round: RequestRound): RequestRoundTable {
  return {
    request_id: requestId,
    round: round.round,
    content: JSON.stringify(round.content),
    outcome: round.outcome,
    notes: round.notes ?? null,
    comments: round.comments === undefined ? null : JSON.stringify(round.comments),
    at: round.at === undefined ? null : round.at.getTime(),
  };
}

const OUTCOMES = ["open", "changes-requested", "answered", "withdrawn"] as const;

export function rowToRound(row: RequestRoundTable): RequestRound {
  if (!isOneOf(OUTCOMES, row.outcome)) return corrupt(row.request_id, "round outcome");
  const comments: InlineComment[] | undefined =
    row.comments === null
      ? undefined
      : parseStoredJson(CommentsSchema, row.comments, `request ${row.request_id} comments`);
  return {
    round: row.round,
    content: parseContent(row.request_id, row.content),
    outcome: row.outcome,
    ...(row.notes === null ? {} : { notes: row.notes }),
    ...(comments === undefined ? {} : { comments }),
    ...(row.at === null ? {} : { at: new Date(row.at) }),
  };
}

export function rowToMessage(row: RequestMessageTable): ThreadMessage {
  if (row.author !== "user" && row.author !== "agent") {
    return corrupt(row.request_id, "message author");
  }
  return { seq: row.seq, author: row.author, text: row.text, at: new Date(row.at) };
}
