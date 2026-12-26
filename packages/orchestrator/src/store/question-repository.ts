import type { ProjectId } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import { sql, type Kysely } from "kysely";
import type { ChatMessage } from "../domain/message.ts";
import type { ChatStore } from "../ports.ts";
import { insertMessage, messagesWithQuestions, withRefs } from "./message-queries.ts";
import type { OrchestratorDb } from "./schema.ts";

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

/** The question methods of the chat store; `stored` reads a message just written. */
export function questionMethods(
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
      const rows = await messagesWithQuestions(db)
        .where("q.project_id", "=", p)
        .where(sql<boolean>`q.settled_done = 0`)
        .where(sql<boolean>`q.attempt >= coalesce(asked.routed_attempt, 0)`)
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
