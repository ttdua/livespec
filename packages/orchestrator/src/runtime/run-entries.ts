import type { Context } from "@earendil-works/chord/context";
import {
  defineEntry,
  type Cursor,
  type EntryId,
  type EntryRecord,
  type HookApi,
} from "@earendil-works/pi-durable";
import type { ProjectId } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import type { ChatStore } from "../ports.ts";
import { CHAT_USER_ENTRY } from "./wake.ts";

export const ROUTE_NUDGE_ENTRY = "livespec.route-nudge";

/** A user message placed in the conversation, at its routing attempt. */
export const ChatUserEntry = defineEntry<{ messageId: string; attempt: number }>(CHAT_USER_ENTRY);

/** The nudge a run got for these messages; a message is nudged at most once per run. */
export const RouteNudgeEntry = defineEntry<{ messageIds: string[] }>(ROUTE_NUDGE_ENTRY);

/** The user messages of a run, in order and without repeats, and the ones it was nudged about. */
export type RunMessages = Readonly<{ messageIds: readonly string[]; nudged: ReadonlySet<string> }>;

const PAGE = 200;

function collect(items: readonly EntryRecord[], ids: Set<string>, nudged: Set<string>): void {
  for (const entry of items) {
    if (ChatUserEntry.is(entry)) ids.add(entry.data.messageId);
    else if (RouteNudgeEntry.is(entry)) for (const id of entry.data.messageIds) nudged.add(id);
  }
}

/** Reads the run's entries from `first` to `last` (to the newest without `last`). */
export async function readRunMessages(
  api: Pick<HookApi, "entries">,
  range: Readonly<{ first: EntryId; last?: EntryId }>,
  context: Context,
): Promise<RunMessages> {
  const ids = new Set<string>();
  const nudged = new Set<string>();
  const query = {
    minEntryId: range.first,
    ...(range.last === undefined ? {} : { maxEntryId: range.last }),
    order: "ascending",
  } as const;
  let cursor: Cursor | undefined;
  do {
    const page = await api.entries(query, PAGE, cursor, context);
    collect(page.items, ids, nudged);
    cursor = page.next;
  } while (cursor !== undefined);
  return { messageIds: [...ids], nudged };
}

/** The messages among `ids` with no routing record or marked handed back, in order. */
export async function unroutedOf(
  deps: Readonly<{ routing: RoutingLog; chat: ChatStore }>,
  projectId: ProjectId,
  ids: readonly string[],
): Promise<readonly string[]> {
  if (ids.length === 0) return [];
  const records = await deps.routing.list(projectId, ids);
  const routed = ids.flatMap((id, i) => {
    const record = records[i];
    return record === undefined ? [] : [{ id, attempt: routingAttempt(record) }];
  });
  const handedBack = await deps.chat.handedBackAmong(projectId, routed);
  const routedIds = new Set(routed.map((r) => r.id));
  return ids.filter((id) => !routedIds.has(id) || handedBack.has(id));
}
