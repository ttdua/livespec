import { err, ok, type Async, type ProjectId } from "@livespec/contracts";
import { decodeCursor, encodeCursor, pageLimit } from "../domain/cursor.ts";
import type { ChatEntry, ChatPage } from "../ports.ts";
import type { OrchestratorDeps } from "./deps.ts";

/**
 * Newest first, keyset by `seq`. Four store queries at most whatever the page size: the page with
 * one more row to tell whether another page exists, its references and widgets, and the routing
 * records (two queries) of its user messages.
 */
export async function listMessages(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  opts: Readonly<{ cursor?: string; limit?: number }>,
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
  });
  const messages = rows.slice(0, limit.value);
  const records = await deps.routing.list(
    projectId,
    messages.filter((m) => m.author === "user").map((m) => m.id),
  );
  const routed = new Map(
    messages.filter((m) => m.author === "user").map((m, i) => [m.id, records[i]] as const),
  );
  const entries = messages.map((message): ChatEntry => {
    const routing = routed.get(message.id);
    return routing === undefined ? { message } : { message, routing };
  });
  const last = messages.at(-1);
  return ok({
    entries,
    ...(rows.length > limit.value && last !== undefined ? { next: encodeCursor(last.seq) } : {}),
  });
}
