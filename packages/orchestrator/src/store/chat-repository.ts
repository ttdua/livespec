import type { ProjectId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import { sql, type Kysely, type Selectable } from "kysely";
import type { ChatMessage, NewChatMessage } from "../domain/message.ts";
import type { ChatStore } from "../ports.ts";
import { rowToMessage } from "./rows.ts";
import type { ChatMessagesTable, ChatRefsTable, OrchestratorDb } from "./schema.ts";

type MessageRow = Selectable<ChatMessagesTable>;
type RefRow = Selectable<ChatRefsTable>;

async function withRefs(
  db: Kysely<OrchestratorDb>,
  rows: readonly MessageRow[],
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

export function sqliteChatStore(db: Kysely<OrchestratorDb>): ChatStore {
  const find = (p: ProjectId, id: string) =>
    db
      .selectFrom("orchestrator_chat_messages")
      .selectAll()
      .where("project_id", "=", p)
      .where("id", "=", id)
      .executeTakeFirst();

  const attemptOf = (row: MessageRow): number => row.handed_back_attempt ?? 1;

  return {
    async insert(m) {
      const { row, added } = await db.transaction().execute(async (trx) => {
        const byKey = await trx
          .selectFrom("orchestrator_chat_messages")
          .selectAll()
          .where("project_id", "=", m.projectId)
          .where("idempotency_key", "=", m.key)
          .executeTakeFirst();
        if (byKey !== undefined) return { row: byKey, added: false };
        const next = await trx
          .selectFrom("orchestrator_chat_messages")
          .select(sql<number>`coalesce(max(seq), 0) + 1`.as("seq"))
          .where("project_id", "=", m.projectId)
          .executeTakeFirstOrThrow();
        const id = `msg-${next.seq}`;
        const inserted = await trx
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
          .returningAll()
          .executeTakeFirstOrThrow();
        const refs = refValues(m, id);
        if (refs.length > 0) await trx.insertInto("orchestrator_chat_refs").values(refs).execute();
        return { row: inserted, added: true };
      });
      const [message] = await withRefs(db, [row]);
      if (message === undefined) throw new Error("unreachable: stored message vanished");
      return { message, added };
    },

    async get(p, id) {
      const row = await find(p, id);
      if (row === undefined) return undefined;
      return (await withRefs(db, [row]))[0];
    },

    async page(p, { beforeSeq, limit }) {
      let query = db
        .selectFrom("orchestrator_chat_messages")
        .selectAll()
        .where("project_id", "=", p);
      if (beforeSeq !== undefined) query = query.where("seq", "<", beforeSeq);
      const rows = await query.orderBy("seq", "desc").limit(limit).execute();
      return withRefs(db, rows);
    },

    async markSubmitted(p, id, attempt) {
      await db
        .updateTable("orchestrator_chat_messages")
        .set({ submitted_attempt: attempt })
        .where("project_id", "=", p)
        .where("id", "=", id)
        .where("submitted_attempt", "<", attempt)
        .execute();
    },

    async markHandedBack(p, id, attempt, at, reason) {
      const result = await db
        .updateTable("orchestrator_chat_messages")
        .set({
          handed_back_attempt: attempt,
          handed_back_at: at.getTime(),
          handed_back_reason: reason,
        })
        .where("project_id", "=", p)
        .where("id", "=", id)
        .where((eb) =>
          eb.or([eb("handed_back_attempt", "is", null), eb("handed_back_attempt", "<", attempt)]),
        )
        .executeTakeFirst();
      return result.numUpdatedRows > 0n;
    },

    async isHandedBack(p, id, currentAttempt) {
      const row = await find(p, id);
      return row?.handed_back_attempt === currentAttempt;
    },

    async pendingSubmissions(p) {
      let query = db
        .selectFrom("orchestrator_chat_messages")
        .selectAll()
        .where("author", "=", "user")
        .where((eb) =>
          eb.or([eb("thread_kind", "is", null), eb("handed_back_attempt", "is not", null)]),
        );
      if (p !== undefined) query = query.where("project_id", "=", p);
      const rows = await query.orderBy("project_id").orderBy("seq").execute();
      const pending = rows.filter((r) => r.submitted_attempt < attemptOf(r));
      const messages = await withRefs(db, pending);
      const rowOf = new Map(pending.map((r) => [r.id + "\u0000" + r.project_id, r]));
      return messages.map((message) => {
        const row = rowOf.get(message.id + "\u0000" + message.projectId);
        const note = row?.handed_back_reason;
        return {
          message,
          attempt: row === undefined ? 1 : attemptOf(row),
          ...(note === null || note === undefined ? {} : { note }),
        };
      });
    },

    async submittedMessages(p) {
      const rows = await db
        .selectFrom("orchestrator_chat_messages")
        .select(["id", "submitted_attempt", "handed_back_attempt"])
        .where("project_id", "=", p)
        .where("author", "=", "user")
        .where("submitted_attempt", ">", 0)
        .orderBy("seq")
        .execute();
      return rows
        .filter((r) => r.submitted_attempt >= (r.handed_back_attempt ?? 1))
        .map((r) => ({ id: r.id, attempt: r.handed_back_attempt ?? 1 }));
    },

    async pendingThreadReplies() {
      const rows = await db
        .selectFrom("orchestrator_chat_messages")
        .selectAll()
        .where("author", "=", "user")
        .where("thread_kind", "is not", null)
        .orderBy("project_id")
        .orderBy("seq")
        .execute();
      return withRefs(db, rows);
    },

    async rememberUndelivered(p, eventId, route) {
      await db
        .insertInto("orchestrator_undelivered_events")
        .values({ project_id: p, event_id: eventId, route })
        .onConflict((oc) => oc.columns(["project_id", "event_id"]).doNothing())
        .execute();
    },

    async undelivered(p) {
      let query = db.selectFrom("orchestrator_undelivered_events").selectAll();
      if (p !== undefined) query = query.where("project_id", "=", p);
      const rows = await query.orderBy("seq").execute();
      return rows.map((r) => ({
        projectId: storedId("project", "undelivered event", r.project_id),
        eventId: r.event_id,
        route: r.route,
      }));
    },

    async recordRedeliveryFailure(p, eventId) {
      const row = await db
        .updateTable("orchestrator_undelivered_events")
        .set({ attempts: sql<number>`attempts + 1` })
        .where("project_id", "=", p)
        .where("event_id", "=", eventId)
        .returning("attempts")
        .executeTakeFirst();
      return row?.attempts ?? 0;
    },

    async forgetUndelivered(p, eventId) {
      await db
        .deleteFrom("orchestrator_undelivered_events")
        .where("project_id", "=", p)
        .where("event_id", "=", eventId)
        .execute();
    },

    async conversationOf(p) {
      const row = await db
        .selectFrom("orchestrator_conversations")
        .selectAll()
        .where("project_id", "=", p)
        .executeTakeFirst();
      return row === undefined
        ? undefined
        : { conversationId: row.conversation_id, wakes: row.wakes };
    },

    async saveConversation(p, conversationId) {
      await db
        .insertInto("orchestrator_conversations")
        .values({ project_id: p, conversation_id: conversationId, wakes: 0 })
        .onConflict((oc) => oc.column("project_id").doNothing())
        .execute();
      const row = await db
        .selectFrom("orchestrator_conversations")
        .select("conversation_id")
        .where("project_id", "=", p)
        .executeTakeFirstOrThrow();
      return row.conversation_id;
    },

    async recordWake(p) {
      const row = await db
        .updateTable("orchestrator_conversations")
        .set({ wakes: sql<number>`wakes + 1` })
        .where("project_id", "=", p)
        .returning("wakes")
        .executeTakeFirst();
      return row?.wakes ?? 0;
    },

    async rememberOwnRequest(requestId) {
      await db
        .insertInto("orchestrator_own_requests")
        .values({ request_id: requestId })
        .onConflict((oc) => oc.column("request_id").doNothing())
        .execute();
    },

    async isOwnRequest(requestId) {
      const row = await db
        .selectFrom("orchestrator_own_requests")
        .select("request_id")
        .where("request_id", "=", requestId)
        .executeTakeFirst();
      return row !== undefined;
    },

    async markScopeDecisionPending(p, changeId, key) {
      await db
        .insertInto("orchestrator_pending_scope_decisions")
        .values({ project_id: p, idempotency_key: key, change_id: changeId })
        .onConflict((oc) => oc.columns(["project_id", "idempotency_key"]).doNothing())
        .execute();
    },

    async resolveScopeDecision(p, key, requestId) {
      await db.transaction().execute(async (trx) => {
        if (requestId !== undefined) {
          await trx
            .insertInto("orchestrator_own_requests")
            .values({ request_id: requestId })
            .onConflict((oc) => oc.column("request_id").doNothing())
            .execute();
        }
        await trx
          .deleteFrom("orchestrator_pending_scope_decisions")
          .where("project_id", "=", p)
          .where("idempotency_key", "=", key)
          .execute();
      });
    },

    async clearPendingScopeDecisions() {
      await db.deleteFrom("orchestrator_pending_scope_decisions").execute();
    },

    async hasPendingScopeDecision(p, changeId) {
      const row = await db
        .selectFrom("orchestrator_pending_scope_decisions")
        .select("change_id")
        .where("project_id", "=", p)
        .where("change_id", "=", changeId)
        .executeTakeFirst();
      return row !== undefined;
    },
  };
}
