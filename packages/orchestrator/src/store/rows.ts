import { isOneOf, type ChangeId, type ShapingId } from "@livespec/contracts";
import { parseStoredJson, storedId } from "@livespec/store";
import { REFERENCE_KINDS, type Reference } from "@livespec/references";
import type { Selectable } from "kysely";
import * as v from "valibot";
import type { ChatQuestion, RedirectTarget, Settler } from "../domain/clarification.ts";
import type { ChatAuthor, ChatMessage, ChatThread } from "../domain/message.ts";
import type { ChatMessagesTable, ChatRefsTable } from "./schema.ts";

const AUTHORS = ["user", "orchestrator"] as const satisfies readonly ChatAuthor[];

const SETTLERS = ["user", "orchestrator"] as const satisfies readonly Settler[];

const storedTarget = v.union([
  v.strictObject({ decision: v.literal("reply") }),
  v.strictObject({ decision: v.literal("attach"), changeId: v.string() }),
  v.strictObject({ decision: v.literal("shape"), shapingId: v.string() }),
  v.strictObject({ decision: v.literal("shape"), title: v.string() }),
]);
const storedChoices = v.array(storedTarget);

/** The question a message asks, as joined to its row; every column is null on another message. */
export type QuestionColumns = Readonly<{
  q_message_id: string | null;
  q_attempt: number | null;
  q_choices: string | null;
  q_settled_target: string | null;
  q_settled_by: string | null;
  q_settled_done: number | null;
  /** Hand-back attempt of the message asked about. */
  q_handed_back_attempt: number | null;
}>;

function targetOf(owner: string, stored: v.InferOutput<typeof storedTarget>): RedirectTarget {
  if (stored.decision === "attach") {
    return { decision: "attach", changeId: storedId("change", owner, stored.changeId) };
  }
  if (stored.decision === "shape" && "shapingId" in stored) {
    return { decision: "shape", shapingId: storedId("shaping", owner, stored.shapingId) };
  }
  return stored;
}

function settledOf(owner: string, row: QuestionColumns): ChatQuestion["settled"] {
  if (row.q_settled_target === null) return undefined;
  if (row.q_settled_by === null || !isOneOf(SETTLERS, row.q_settled_by)) {
    throw new Error(`corrupt ${owner}: unknown settler`);
  }
  return {
    target: targetOf(owner, parseStoredJson(storedTarget, row.q_settled_target, owner)),
    by: row.q_settled_by,
    done: row.q_settled_done === 1,
  };
}

function questionOf(owner: string, row: QuestionColumns): ChatQuestion | undefined {
  if (row.q_message_id === null || row.q_attempt === null || row.q_choices === null) {
    return undefined;
  }
  const settled = settledOf(owner, row);
  return {
    messageId: row.q_message_id,
    attempt: row.q_attempt,
    choices: parseStoredJson(storedChoices, row.q_choices, owner).map((c) => targetOf(owner, c)),
    ...(row.q_handed_back_attempt === row.q_attempt ? { withdrawn: true } : {}),
    ...(settled === undefined ? {} : { settled }),
  };
}

function clarifiedAttemptOf(row: Selectable<ChatMessagesTable>): number | undefined {
  if (row.clarified_attempt === null) return undefined;
  return row.clarified_attempt === row.handed_back_attempt ? undefined : row.clarified_attempt;
}

function threadOf(owner: string, row: Selectable<ChatMessagesTable>): ChatThread | undefined {
  if (row.thread_kind === null || row.thread_id === null) return undefined;
  if (row.thread_kind === "change") {
    return { kind: "change", id: storedId("change", owner, row.thread_id) satisfies ChangeId };
  }
  if (row.thread_kind === "shaping") {
    return { kind: "shaping", id: storedId("shaping", owner, row.thread_id) satisfies ShapingId };
  }
  throw new Error(`corrupt ${owner}: unknown thread kind ${row.thread_kind}`);
}

function referenceOf(owner: string, row: Selectable<ChatRefsTable>): Reference {
  if (!isOneOf(REFERENCE_KINDS, row.kind)) {
    throw new Error(`corrupt ${owner}: unknown reference kind ${row.kind}`);
  }
  return { kind: row.kind, id: row.ref_id, version: row.version };
}

export function rowToMessage(
  row: Selectable<ChatMessagesTable> & QuestionColumns,
  refs: readonly Selectable<ChatRefsTable>[],
): ChatMessage {
  const owner = `chat message ${row.project_id}/${row.id}`;
  if (!isOneOf(AUTHORS, row.author)) throw new Error(`corrupt ${owner}: unknown author`);
  const thread = threadOf(owner, row);
  const question = questionOf(owner, row);
  const clarifiedAttempt = clarifiedAttemptOf(row);
  const of = (role: string) =>
    refs
      .filter((r) => r.role === role)
      .toSorted((a, b) => a.position - b.position)
      .map((r) => referenceOf(owner, r));
  return {
    id: row.id,
    projectId: storedId("project", owner, row.project_id),
    seq: row.seq,
    author: row.author,
    text: row.text,
    at: new Date(row.created_at),
    references: of("chip"),
    widgets: of("widget"),
    ...(thread === undefined ? {} : { thread }),
    ...(row.reply_to === null ? {} : { replyTo: row.reply_to }),
    ...(question === undefined ? {} : { question }),
    ...(clarifiedAttempt === undefined ? {} : { clarifiedAttempt }),
  };
}
