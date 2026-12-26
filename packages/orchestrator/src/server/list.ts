import { err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { awaitsAnswer, chosenIndex, isOpen, type ChatQuestion } from "../domain/clarification.ts";
import { decodeCursor, encodeCursor, pageLimit } from "../domain/cursor.ts";
import type { ChatMessage, ChatThread } from "../domain/message.ts";
import type { ChatEntry, ChatEntryQuestion, ChatPage } from "../ports.ts";
import type { OrchestratorDeps } from "./deps.ts";

type Records = ReadonlyMap<string, RoutingRecord | undefined>;

function questionView(question: ChatQuestion, records: Records): ChatEntryQuestion {
  const { messageId, choices } = question;
  const open = isOpen(question, records.get(messageId));
  const chosen = open ? undefined : chosenIndex(question);
  return { messageId, choices, open, ...(chosen === undefined ? {} : { chosen }) };
}

function entryOf(message: ChatMessage, records: Records): ChatEntry {
  if (message.question !== undefined) {
    return { message, question: questionView(message.question, records) };
  }
  const routing = message.author === "user" ? records.get(message.id) : undefined;
  if (routing === undefined) return { message };
  const { clarifiedAttempt } = message;
  const waiting = clarifiedAttempt !== undefined && awaitsAnswer(clarifiedAttempt, routing);
  return { message, routing, ...(waiting ? { waiting } : {}) };
}

/**
 * Newest first, keyset by `seq`. Four store queries at most whatever the page size: the page with
 * one more row to tell whether another page exists, its references and widgets, and the routing
 * records (two queries) of its user messages and of the messages its questions ask about.
 */
export async function listMessages(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  opts: Readonly<{ cursor?: string; limit?: number; thread?: ChatThread }>,
): Async<ChatPage, "invalid-cursor" | "invalid-page"> {
  const limit = pageLimit(opts.limit);
  if (!limit.ok) return err(limit.error);
  let beforeSeq: number | undefined;
  if (opts.cursor !== undefined) {
    const cursor = decodeCursor(opts.cursor);
    if (!cursor.ok) return err(cursor.error);
    beforeSeq = cursor.value;
  }
  const rows = await deps.chat.page(projectId, {
    ...(beforeSeq === undefined ? {} : { beforeSeq }),
    limit: limit.value + 1,
    ...(opts.thread === undefined ? {} : { thread: opts.thread }),
  });
  const messages = rows.slice(0, limit.value);
  const routedIds = [
    ...new Set(
      messages.flatMap((m) => {
        if (m.question !== undefined) return [m.question.messageId];
        return m.author === "user" ? [m.id] : [];
      }),
    ),
  ];
  const found = await deps.routing.list(projectId, routedIds);
  const records = new Map(routedIds.map((id, i) => [id, found[i]] as const));
  const entries = messages.map((message) => entryOf(message, records));
  const last = messages.at(-1);
  return ok({
    entries,
    ...(rows.length > limit.value && last !== undefined ? { next: encodeCursor(last.seq) } : {}),
  });
}
