import { err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { awaitsAnswer, chosenIndex, isOpen, type ChatQuestion } from "../domain/clarification.ts";
import { decodeCursor, encodeCursor, pageLimit } from "../domain/cursor.ts";
import type { ChatMessage, ChatThread } from "../domain/message.ts";
import type { ChatEntry, ChatEntryQuestion, ChatPage, PageDirection } from "../ports.ts";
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

type Slice = Readonly<{ messages: readonly ChatMessage[]; beyond?: ChatMessage }>;
type Ends = Pick<ChatPage, "next" | "previous">;

/**
 * Newest first, keyset by `seq`, either way. Four store queries at most whatever the page size: the
 * page with one more row to tell whether another page exists, its references and widgets, and the
 * routing records (two queries) of its user messages and of the messages its questions ask about.
 */
export async function listMessages(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  opts: Readonly<{
    cursor?: string;
    limit?: number;
    thread?: ChatThread;
    direction?: PageDirection;
  }>,
): Async<ChatPage, "invalid-cursor" | "invalid-page"> {
  const limit = pageLimit(opts.limit);
  if (!limit.ok) return err(limit.error);
  let seq: number | undefined;
  if (opts.cursor !== undefined) {
    const cursor = decodeCursor(opts.cursor);
    if (!cursor.ok) return err(cursor.error);
    seq = cursor.value;
  }
  const direction = opts.direction ?? "older";
  const slice =
    direction === "older"
      ? await readOlder(deps, projectId, limit.value, seq, opts.thread)
      : await readNewer(deps, projectId, limit.value, seq, opts.thread);
  const messages = slice.messages;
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
  const ends =
    direction === "older" ? olderEnds(opts.cursor, slice) : newerEnds(opts.cursor, slice);
  return ok({ entries, ...ends });
}

/** The old end is the next older cursor; the new end repeats the cursor the read started from. */
function olderEnds(cursor: string | undefined, slice: Slice): Ends {
  const last = slice.messages.at(-1);
  const next =
    slice.beyond !== undefined && last !== undefined ? encodeCursor(last.seq) : undefined;
  return {
    ...(next === undefined ? {} : { next }),
    ...(cursor === undefined ? {} : { previous: cursor }),
  };
}

/** The new end is the next newer cursor; the old end repeats the cursor the read started from. */
function newerEnds(cursor: string | undefined, slice: Slice): Ends {
  const previous = slice.beyond === undefined ? undefined : encodeCursor(slice.beyond.seq);
  return {
    ...(cursor === undefined ? {} : { next: cursor }),
    ...(previous === undefined ? {} : { previous }),
  };
}

async function readOlder(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  limit: number,
  beforeSeq: number | undefined,
  thread: ChatThread | undefined,
): Promise<Slice> {
  const rows = await deps.chat.page(projectId, {
    ...(beforeSeq === undefined ? {} : { beforeSeq }),
    limit: limit + 1,
    ...(thread === undefined ? {} : { thread }),
  });
  const beyond = rows.at(limit);
  return { messages: rows.slice(0, limit), ...(beyond === undefined ? {} : { beyond }) };
}

async function readNewer(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  limit: number,
  fromSeq: number | undefined,
  thread: ChatThread | undefined,
): Promise<Slice> {
  const rows = await deps.chat.page(projectId, {
    fromSeq: fromSeq ?? 1,
    limit: limit + 1,
    ...(thread === undefined ? {} : { thread }),
  });
  const beyond = rows.length > limit ? rows[0] : undefined;
  return {
    messages: beyond === undefined ? rows : rows.slice(1),
    ...(beyond === undefined ? {} : { beyond }),
  };
}
