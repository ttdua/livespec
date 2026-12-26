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
import { routedAttempts } from "../domain/attempt.ts";
import type { ChatStore } from "../ports.ts";
import { CHAT_USER_ENTRY } from "./wake.ts";

export const ROUTE_NUDGE_ENTRY = "livespec.route-nudge";

/** A user message placed in the conversation, at its routing attempt. */
export const ChatUserEntry = defineEntry<{ messageId: string; attempt: number }>(CHAT_USER_ENTRY);

/** The nudge a run got for these messages; a message is nudged at most once per run. */
export const RouteNudgeEntry = defineEntry<{ messageIds: string[] }>(ROUTE_NUDGE_ENTRY);

/** The user messages of a run, in order and without repeats, and the ones it was nudged about. */
export type RunMessages = Readonly<{ messageIds: readonly string[]; nudged: ReadonlySet<string> }>;

/** Entries from `first` to `last`, or to the newest without `last`. */
type EntryRange = Readonly<{ first: EntryId; last?: EntryId }>;

const PAGE = 200;

/** The raw entries of `range`, oldest first. */
export async function readEntries(
  api: Pick<HookApi, "entries">,
  range: EntryRange,
  context: Context,
): Promise<readonly EntryRecord[]> {
  const entries: EntryRecord[] = [];
  const query = {
    minEntryId: range.first,
    ...(range.last === undefined ? {} : { maxEntryId: range.last }),
    order: "ascending",
  } as const;
  let cursor: Cursor | undefined;
  do {
    const page = await api.entries(query, PAGE, cursor, context);
    entries.push(...page.items);
    cursor = page.next;
  } while (cursor !== undefined);
  return entries;
}

/** Reads which user messages the entries of `range` hold and which ones were nudged. */
export async function readRunMessages(
  api: Pick<HookApi, "entries">,
  range: EntryRange,
  context: Context,
): Promise<RunMessages> {
  const ids = new Set<string>();
  const nudged = new Set<string>();
  for (const entry of await readEntries(api, range, context)) {
    if (ChatUserEntry.is(entry)) ids.add(entry.data.messageId);
    else if (RouteNudgeEntry.is(entry)) for (const id of entry.data.messageIds) nudged.add(id);
  }
  return { messageIds: [...ids], nudged };
}

const inputText = (entry: EntryRecord): string => {
  const message = entry.model?.[0];
  return message?.role === "user" && typeof message.content === "string" ? message.content : "";
};

/**
 * The run's user messages by id, in order of their first entry, each with its newest entry and the
 * text the model read there, with the hand-back reason when it has one.
 */
export async function readRunTexts(
  api: Pick<HookApi, "entries">,
  range: EntryRange,
  context: Context,
): Promise<ReadonlyMap<string, Readonly<{ entryId: EntryId; text: string }>>> {
  const texts = new Map<string, { entryId: EntryId; text: string }>();
  for (const entry of await readEntries(api, range, context)) {
    if (ChatUserEntry.is(entry)) {
      texts.set(entry.data.messageId, { entryId: entry.id, text: inputText(entry) });
    }
  }
  return texts;
}

/** The messages among `ids` with no routing record or marked handed back, in order. */
export async function unroutedOf(
  deps: Readonly<{ routing: RoutingLog; chat: ChatStore }>,
  projectId: ProjectId,
  ids: readonly string[],
): Promise<readonly string[]> {
  if (ids.length === 0) return [];
  const routed = routedAttempts(ids, await deps.routing.list(projectId, ids));
  const handedBack = await deps.chat.handedBackAmong(projectId, routed);
  const routedIds = new Set(routed.map((r) => r.id));
  return ids.filter((id) => !routedIds.has(id) || handedBack.has(id));
}
