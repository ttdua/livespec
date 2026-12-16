import { isOneOf, type ChangeId, type ShapingId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import { REFERENCE_KINDS, type Reference } from "@livespec/references";
import type { Selectable } from "kysely";
import type { ChatAuthor, ChatMessage, ChatThread } from "../domain/message.ts";
import type { ChatMessagesTable, ChatRefsTable } from "./schema.ts";

const AUTHORS = ["user", "orchestrator"] as const satisfies readonly ChatAuthor[];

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
  row: Selectable<ChatMessagesTable>,
  refs: readonly Selectable<ChatRefsTable>[],
): ChatMessage {
  const owner = `chat message ${row.project_id}/${row.id}`;
  if (!isOneOf(AUTHORS, row.author)) throw new Error(`corrupt ${owner}: unknown author`);
  const thread = threadOf(owner, row);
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
  };
}
