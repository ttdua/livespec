import { err, ok, type Async, type ProjectId } from "@livespec/contracts";
import { decodeCursor, encodeCursor, pageLimit } from "../domain/cursor.ts";
import type { ChatMessage, ChatThread } from "../domain/message.ts";
import type { ChatEntry, ChatPage, PageDirection } from "../ports.ts";
import type { OrchestratorDeps } from "./deps.ts";

type Slice = Readonly<{ messages: readonly ChatMessage[]; beyond?: ChatMessage }>;
type Ends = Pick<ChatPage, "next" | "previous">;

/**
 * Newest first, keyset by `seq`, either way. Four store queries at most whatever the page size: the
 * page with one more row to tell whether another page exists, its references and widgets, and the
 * routing records (two queries) of its user messages.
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
  const userMessages = messages.filter((m) => m.author === "user");
  const records = await deps.routing.list(
    projectId,
    userMessages.map((m) => m.id),
  );
  const routed = new Map(userMessages.map((m, i) => [m.id, records[i]] as const));
  const entries = messages.map((message): ChatEntry => {
    const routing = routed.get(message.id);
    return routing === undefined ? { message } : { message, routing };
  });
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
