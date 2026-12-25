import type { ProjectId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import {
  sql,
  type Kysely,
  type Selectable,
  type SelectQueryBuilder,
  type Transaction,
} from "kysely";
import type { ChatMessage, NewChatMessage } from "../domain/message.ts";
import type { ChatStore, PendingCursor } from "../ports.ts";
import { rowToMessage, type QuestionColumns } from "./rows.ts";
import type { ChatMessagesTable, ChatRefsTable, OrchestratorDb } from "./schema.ts";

type MessageRow = Selectable<ChatMessagesTable>;
type RefRow = Selectable<ChatRefsTable>;
type JoinedRow = MessageRow & QuestionColumns;

/** Message rows, each with the question it asks. */
const messagesWithQuestions = (db: Kysely<OrchestratorDb>) =>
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
const asksNothing = (row: MessageRow): JoinedRow => ({ ...row, ...NO_QUESTION });

async function withRefs(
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

type Messages = SelectQueryBuilder<OrchestratorDb, "orchestrator_chat_messages", MessageRow>;

const byPosition = (a: MessageRow, b: MessageRow): number =>
  a.project_id === b.project_id ? a.seq - b.seq : a.project_id < b.project_id ? -1 : 1;

/** Rows strictly after the cursor in `(project_id, seq)` order; `project` pins one project. */
function afterCursor(q: Messages, cursor: PendingCursor | undefined, project?: ProjectId) {
  if (cursor === undefined) return q;
  if (project !== undefined) return q.where("seq", ">", cursor.seq);
  return q.where((eb) =>
    eb.or([
      eb("project_id", ">", cursor.projectId),
      eb.and([eb("project_id", "=", cursor.projectId), eb("seq", ">", cursor.seq)]),
    ]),
  );
}

type Branch = (
  cursor: PendingCursor | undefined,
  limit: number | undefined,
) => Promise<MessageRow[]>;

/**
 * Reads each branch (a query on its own partial index) after the cursor, merges them by position
 * without repeats and cuts at `limit`; a row in two branches is read once.
 */
async function readBranches(
  branches: readonly Branch[],
  page: { after?: PendingCursor; limit?: number },
): Promise<{ rows: MessageRow[]; next?: PendingCursor }> {
  const read = await Promise.all(branches.map((branch) => branch(page.after, page.limit)));
  const seen = new Set<string>();
  const merged = read
    .flat()
    .toSorted(byPosition)
    .filter((r) => {
      const key = `${r.project_id}\u0000${r.seq}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, page.limit);
  const last = merged.at(-1);
  return {
    rows: merged,
    ...(page.limit === undefined || merged.length < page.limit || last === undefined
      ? {}
      : {
          next: { projectId: storedId("project", "chat cursor", last.project_id), seq: last.seq },
        }),
  };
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
async function insertMessage(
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

type QuestionMethods = Pick<
  ChatStore,
  | "insertQuestion"
  | "questionAbout"
  | "unsettledQuestions"
  | "claimedQuestions"
  | "claimQuestion"
  | "releaseQuestion"
  | "finishQuestions"
>;

function questionMethods(
  db: Kysely<OrchestratorDb>,
  stored: (p: ProjectId, id: string) => Promise<ChatMessage>,
): QuestionMethods {
  const updateQuestion = (p: ProjectId, messageId: string, attempt: number) =>
    db
      .updateTable("orchestrator_clarifications")
      .where("project_id", "=", p)
      .where("message_id", "=", messageId)
      .where("attempt", "=", attempt)
      .where("settled_done", "=", 0);

  return {
    async insertQuestion(m, { messageId, attempt, choices }) {
      const { id, added } = await db.transaction().execute(async (trx) => {
        const inserted = await insertMessage(trx, m);
        if (!inserted.added) return inserted;
        await trx
          .insertInto("orchestrator_clarifications")
          .values({
            project_id: m.projectId,
            message_id: messageId,
            attempt,
            question_id: inserted.id,
            choices: JSON.stringify(choices),
          })
          .execute();
        await trx
          .updateTable("orchestrator_chat_messages")
          .set({ clarified_attempt: attempt })
          .where("project_id", "=", m.projectId)
          .where("id", "=", messageId)
          .execute();
        return inserted;
      });
      return { message: await stored(m.projectId, id), added };
    },

    async questionAbout(p, messageId, attempt) {
      const rows = await messagesWithQuestions(db)
        .where("q.project_id", "=", p)
        .where("q.message_id", "=", messageId)
        .where("q.attempt", "=", attempt)
        .execute();
      return (await withRefs(db, rows))[0];
    },

    async unsettledQuestions(p) {
      let query = messagesWithQuestions(db)
        .where(sql<boolean>`q.settled_done = 0`)
        .where(sql<boolean>`q.attempt >= coalesce(asked.routed_attempt, 0)`);
      if (p !== undefined) query = query.where("q.project_id", "=", p);
      const rows = await query
        .orderBy(sql`+m.project_id`)
        .orderBy(sql`+m.seq`, "desc")
        .execute();
      return withRefs(db, rows);
    },

    async claimedQuestions() {
      const rows = await db
        .selectFrom("orchestrator_clarifications")
        .select(["project_id", "message_id", "question_id"])
        .where(sql<boolean>`settled_done = 0`)
        .where("settled_target", "is not", null)
        .orderBy(sql`+rowid`)
        .execute();
      return rows.map((r) => ({
        projectId: storedId("project", "clarification", r.project_id),
        messageId: r.message_id,
        questionId: r.question_id,
      }));
    },

    async claimQuestion(p, messageId, attempt, target, by) {
      const result = await updateQuestion(p, messageId, attempt)
        .set({ settled_target: JSON.stringify(target), settled_by: by })
        .where("settled_target", "is", null)
        .executeTakeFirst();
      return result.numUpdatedRows > 0n;
    },

    async releaseQuestion(p, messageId, attempt) {
      await updateQuestion(p, messageId, attempt)
        .set({ settled_target: null, settled_by: null })
        .execute();
    },

    async finishQuestions(p, items) {
      if (items.length === 0) return;
      await db
        .updateTable("orchestrator_clarifications")
        .set({ settled_done: 1 })
        .where("project_id", "=", p)
        .where((eb) =>
          eb.or(
            items.map((i) =>
              eb.and([eb("message_id", "=", i.messageId), eb("attempt", "=", i.attempt)]),
            ),
          ),
        )
        .execute();
    },
  };
}

export function sqliteChatStore(db: Kysely<OrchestratorDb>): ChatStore {
  const find = (p: ProjectId, id: string) =>
    db
      .selectFrom("orchestrator_chat_messages")
      .selectAll()
      .where("project_id", "=", p)
      .where("id", "=", id)
      .executeTakeFirst();

  const get = async (p: ProjectId, id: string): Promise<ChatMessage | undefined> => {
    const rows = await messagesWithQuestions(db)
      .where("m.project_id", "=", p)
      .where("m.id", "=", id)
      .execute();
    return (await withRefs(db, rows))[0];
  };

  const stored = async (p: ProjectId, id: string): Promise<ChatMessage> => {
    const message = await get(p, id);
    if (message === undefined) throw new Error("unreachable: stored message vanished");
    return message;
  };

  const attemptOf = (row: MessageRow): number => row.handed_back_attempt ?? 1;

  /** Never-submitted top-level messages and handed-back ones not yet resubmitted, one read each. */
  const pendingBranches = (project: ProjectId | undefined) => {
    const user = (cursor: PendingCursor | undefined, limit: number | undefined) => {
      let q = afterCursor(
        db.selectFrom("orchestrator_chat_messages").selectAll(),
        cursor,
        project,
      ).where("author", "=", "user");
      if (project !== undefined) q = q.where("project_id", "=", project);
      q = q.orderBy("project_id").orderBy("seq");
      return limit === undefined ? q : q.limit(limit);
    };
    return [
      (cursor, limit) =>
        user(cursor, limit)
          .where("submitted_attempt", "=", 0)
          .where("thread_kind", "is", null)
          .execute(),
      (cursor, limit) =>
        user(cursor, limit)
          .where("handed_back_attempt", "is not", null)
          .where(sql<boolean>`submitted_attempt < handed_back_attempt`)
          .execute(),
    ] satisfies Branch[];
  };

  const toPending = async (rows: readonly MessageRow[]) => {
    const messages = await withRefs(db, rows.map(asksNothing));
    return messages.map((message, i) => {
      const row = rows[i];
      const note = row?.handed_back_reason;
      return {
        message,
        attempt: row === undefined ? 1 : attemptOf(row),
        ...(note === null || note === undefined ? {} : { note }),
      };
    });
  };

  return {
    async insert(m) {
      const { id, added } = await db.transaction().execute((trx) => insertMessage(trx, m));
      return { message: await stored(m.projectId, id), added };
    },

    ...questionMethods(db, stored),

    get,

    async many(p, ids) {
      if (ids.length === 0) return [];
      const rows = await messagesWithQuestions(db)
        .where("m.project_id", "=", p)
        .where("m.id", "in", ids)
        .orderBy("m.seq")
        .execute();
      return withRefs(db, rows);
    },

    async page(p, { beforeSeq, limit, thread }) {
      let query = messagesWithQuestions(db).where("m.project_id", "=", p);
      if (beforeSeq !== undefined) query = query.where("m.seq", "<", beforeSeq);
      if (thread !== undefined) {
        query = query.where("m.thread_kind", "=", thread.kind).where("m.thread_id", "=", thread.id);
      }
      const rows = await query.orderBy("m.seq", "desc").limit(limit).execute();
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

    async handedBackReason(p, id, attempt) {
      const row = await find(p, id);
      return row?.handed_back_attempt === attempt ? (row.handed_back_reason ?? "") : undefined;
    },

    async pendingSubmissions(p) {
      const { rows } = await readBranches(pendingBranches(p), {});
      return toPending(rows);
    },

    async pendingSubmissionsPage(page) {
      const { rows, next } = await readBranches(pendingBranches(undefined), page);
      return { items: await toPending(rows), ...(next === undefined ? {} : { next }) };
    },

    async markRouted(p, items) {
      if (items.length === 0) return;
      const highest = new Map<string, number>();
      for (const i of items) highest.set(i.id, Math.max(highest.get(i.id) ?? 0, i.attempt));
      const attempt = sql<number>`case id ${sql.join(
        [...highest].map(([id, n]) => sql`when ${id} then ${n}`),
        sql` `,
      )} end`;
      await db
        .updateTable("orchestrator_chat_messages")
        .set({ routed_attempt: attempt })
        .where("project_id", "=", p)
        .where("id", "in", [...highest.keys()])
        .where(sql<boolean>`coalesce(routed_attempt, 0) < ${attempt}`)
        .execute();
    },

    async handedBackAmong(p, items) {
      if (items.length === 0) return new Set();
      const rows = await db
        .selectFrom("orchestrator_chat_messages")
        .select(["id", "handed_back_attempt"])
        .where("project_id", "=", p)
        .where(
          "id",
          "in",
          items.map((i) => i.id),
        )
        .execute();
      const marked = new Map(rows.map((r) => [r.id, r.handed_back_attempt]));
      return new Set(items.filter((i) => marked.get(i.id) === i.attempt).map((i) => i.id));
    },

    async routingCandidates(p, page) {
      const user = (cursor: PendingCursor | undefined) =>
        afterCursor(
          db
            .selectFrom("orchestrator_chat_messages")
            .selectAll()
            .where("project_id", "=", p)
            .where("author", "=", "user")
            .where("submitted_attempt", ">", 0),
          cursor,
          p,
        )
          .orderBy("seq")
          .limit(page.limit);
      const neverRouted = (cursor: PendingCursor | undefined) =>
        user(cursor)
          .where("routed_attempt", "is", null)
          .where(sql<boolean>`submitted_attempt >= coalesce(handed_back_attempt, 1)`)
          .execute();
      const handedBack = (cursor: PendingCursor | undefined) =>
        user(cursor)
          .where("handed_back_attempt", "is not", null)
          .where(sql<boolean>`submitted_attempt >= handed_back_attempt`)
          .where(sql<boolean>`routed_attempt <= handed_back_attempt`)
          .execute();
      const { rows, next } = await readBranches([neverRouted, handedBack], page);
      return {
        items: rows.map((r) => ({ id: r.id, attempt: attemptOf(r) })),
        ...(next === undefined ? {} : { next }),
      };
    },

    async pendingThreadRepliesPage(page) {
      const { rows, next } = await readBranches(
        [
          (cursor, limit) =>
            afterCursor(db.selectFrom("orchestrator_chat_messages").selectAll(), cursor)
              .where("author", "=", "user")
              .where("routed_attempt", "is", null)
              .where("thread_kind", "is not", null)
              // The unary plus keeps the planner on the unrouted index; both partial indexes fit this read.
              .where(sql<boolean>`+submitted_attempt = 0`)
              .where("handed_back_attempt", "is", null)
              .orderBy("project_id")
              .orderBy("seq")
              .limit(limit ?? -1)
              .execute(),
        ],
        page,
      );
      return {
        items: await withRefs(db, rows.map(asksNothing)),
        ...(next === undefined ? {} : { next }),
      };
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
