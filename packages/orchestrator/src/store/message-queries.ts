import { sql, type Kysely, type Selectable, type Transaction } from "kysely";
import type { ChatMessage, NewChatMessage } from "../domain/message.ts";
import { rowToMessage, type QuestionColumns } from "./rows.ts";
import type { ChatMessagesTable, ChatRefsTable, OrchestratorDb } from "./schema.ts";

export type MessageRow = Selectable<ChatMessagesTable>;
type RefRow = Selectable<ChatRefsTable>;
type JoinedRow = MessageRow & QuestionColumns;

/** Message rows, each with the question it asks. */
export const messagesWithQuestions = (db: Kysely<OrchestratorDb>) =>
  db
    .selectFrom("orchestrator_chat_messages as m")
    .leftJoin("orchestrator_clarifications as q", (join) =>
      join.onRef("q.project_id", "=", "m.project_id").onRef("q.question_id", "=", "m.id"),
    )
    .leftJoin("orchestrator_chat_messages as asked", (join) =>
      join.onRef("asked.project_id", "=", "q.project_id").onRef("asked.id", "=", "q.message_id"),
    )
    .selectAll("m")
    .select([
      "q.message_id as q_message_id",
      "q.attempt as q_attempt",
      "q.choices as q_choices",
      "q.settled_target as q_settled_target",
      "q.settled_by as q_settled_by",
      "q.settled_done as q_settled_done",
      "asked.handed_back_attempt as q_handed_back_attempt",
    ]);

/** A user message asks nothing, so its row needs no join. */
const NO_QUESTION: QuestionColumns = {
  q_message_id: null,
  q_attempt: null,
  q_choices: null,
  q_settled_target: null,
  q_settled_by: null,
  q_settled_done: null,
  q_handed_back_attempt: null,
};
/** `row` as joined to no question. */
export const asksNothing = (row: MessageRow): JoinedRow => ({ ...row, ...NO_QUESTION });

/** The messages of `rows`, in their order, with their references and widgets. */
export async function withRefs(
  db: Kysely<OrchestratorDb>,
  rows: readonly JoinedRow[],
): Promise<ChatMessage[]> {
  const first = rows[0];
  if (first === undefined) return [];
  const refs = await db
    .selectFrom("orchestrator_chat_refs")
    .selectAll()
    .where("project_id", "in", [...new Set(rows.map((r) => r.project_id))])
    .where(
      "message_id",
      "in",
      rows.map((r) => r.id),
    )
    .execute();
  const byMessage = Map.groupBy(refs, (r: RefRow) => `${r.project_id}/${r.message_id}`);
  return rows.map((row) => rowToMessage(row, byMessage.get(`${row.project_id}/${row.id}`) ?? []));
}

function refValues(m: NewChatMessage, id: string) {
  const rows = (role: string, refs: NewChatMessage["references"]) =>
    refs.map((ref, position) => ({
      project_id: m.projectId,
      message_id: id,
      position,
      role,
      kind: ref.kind,
      ref_id: ref.id,
      version: ref.version,
    }));
  return [...rows("chip", m.references), ...rows("widget", m.widgets)];
}

/** Stores the message, or finds the one that already holds its key. */
export async function insertMessage(
  trx: Transaction<OrchestratorDb>,
  m: NewChatMessage,
): Promise<{ id: string; added: boolean }> {
  const byKey = await trx
    .selectFrom("orchestrator_chat_messages")
    .select("id")
    .where("project_id", "=", m.projectId)
    .where("idempotency_key", "=", m.key)
    .executeTakeFirst();
  if (byKey !== undefined) return { id: byKey.id, added: false };
  const next = await trx
    .selectFrom("orchestrator_chat_messages")
    .select(sql<number>`coalesce(max(seq), 0) + 1`.as("seq"))
    .where("project_id", "=", m.projectId)
    .executeTakeFirstOrThrow();
  const id = `msg-${next.seq}`;
  await trx
    .insertInto("orchestrator_chat_messages")
    .values({
      project_id: m.projectId,
      seq: next.seq,
      id,
      author: m.author,
      text: m.text,
      thread_kind: m.thread?.kind ?? null,
      thread_id: m.thread?.id ?? null,
      reply_to: m.replyTo ?? null,
      idempotency_key: m.key,
      submitted_attempt: 0,
      handed_back_attempt: null,
      handed_back_at: null,
      handed_back_reason: null,
      created_at: m.at.getTime(),
    })
    .execute();
  const refs = refValues(m, id);
  if (refs.length > 0) await trx.insertInto("orchestrator_chat_refs").values(refs).execute();
  return { id, added: true };
}
