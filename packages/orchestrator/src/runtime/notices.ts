import type { Context } from "@earendil-works/chord/context";
import {
  AssistantEntry,
  CompactionEntry,
  defineEntry,
  type Cursor,
  type EntryId,
  type EntryRecord,
  type HookApi,
  type InboxItem,
} from "@earendil-works/pi-durable";
import { noticeText, type NoticeFacts } from "../domain/texts.ts";

export const NOTICE_ENTRY = "livespec.notice";
export const WAKE_CONTEXT_ENTRY = "livespec.wake-context";

type StoredNotice = { eventId: string; type: string; ids: Record<string, string> };

/** An event the model sees at its next run; writing it never starts a run. */
export const NoticeEntry = defineEntry<StoredNotice>(NOTICE_ENTRY);

/** The context a wake started: the unseen notices it showed and the ones it left out. */
export const WakeContextEntry = defineEntry<{ shown: StoredNotice[]; left: StoredNotice[] }>(
  WAKE_CONTEXT_ENTRY,
);

const marker = (eventId: string): string => `[${eventId}]`;

/** A notice as a context or a summary shows it; the event id tells that it was shown. */
export const noticeLine = ({ eventId, type, ids }: NoticeFacts): string =>
  `${noticeText(type, ids)} ${marker(eventId)}`;

/**
 * A notice no answered request has held. `shownIn` is what puts it in the model's context: its own
 * entry, or the head marker (a wake context or a summary). Absent while it is left out.
 */
type Unseen = Readonly<{ notice: NoticeFacts; shownIn?: EntryId | "head" }>;

const textOf = (entry: EntryRecord): string =>
  (entry.model ?? [])
    .flatMap((message) => {
      if (message.role !== "user") return [];
      if (typeof message.content === "string") return [message.content];
      return message.content.flatMap((block) => (block.type === "text" ? [block.text] : []));
    })
    .join("\n");

/**
 * A summary shows the notices it names, and replaces the head marker before it and the entries
 * before its `head`.
 */
function summarized(unseen: readonly Unseen[], summary: EntryRecord): readonly Unseen[] {
  const text = textOf(summary);
  const head = summary.head ?? summary.id;
  return unseen.map(({ notice, shownIn }) => {
    if (typeof shownIn === "number" && shownIn >= head) return { notice, shownIn };
    return text.includes(marker(notice.eventId)) ? { notice, shownIn: "head" } : { notice };
  });
}

const answered = (entry: EntryRecord): boolean =>
  AssistantEntry.is(entry) &&
  (entry.model ?? []).some(
    (message) =>
      message.role === "assistant" &&
      message.stopReason !== "error" &&
      message.stopReason !== "aborted",
  );

/** The unseen notices after `entry`, oldest first. */
function after(unseen: readonly Unseen[], entry: EntryRecord): readonly Unseen[] {
  if (WakeContextEntry.is(entry)) {
    const { shown, left } = entry.data;
    return [
      ...shown.map((notice) => ({ notice, shownIn: "head" as const })),
      ...left.map((notice) => ({ notice })),
    ];
  }
  if (NoticeEntry.is(entry)) return [...unseen, { notice: entry.data, shownIn: entry.id }];
  if (CompactionEntry.is(entry)) return summarized(unseen, entry);
  if (answered(entry)) return unseen.filter(({ shownIn }) => shownIn === undefined);
  return unseen;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

const isStoredNotice = (data: unknown): data is StoredNotice =>
  isObject(data) &&
  "eventId" in data &&
  typeof data.eventId === "string" &&
  "type" in data &&
  typeof data.type === "string" &&
  "ids" in data &&
  isObject(data.ids);

/**
 * The notices still waiting in the conversation's inbox, oldest first. An idle conversation keeps
 * them there after a run that ended without placing them, so the history does not hold them yet.
 */
export const queuedNotices = (items: readonly InboxItem[]): readonly NoticeFacts[] =>
  items.flatMap((item) => {
    if (item.mode !== "write" || item.entry["kind"] !== NOTICE_ENTRY) return [];
    const data = item.entry["data"];
    return isStoredNotice(data)
      ? [{ eventId: data.eventId, type: data.type, ids: { ...data.ids } }]
      : [];
  });

const PAGE = 200;

/**
 * The raw history that can hold an unseen notice, oldest first: from the newest wake context on,
 * or without one from after the newest answer.
 */
async function historyToFold(
  read: Pick<HookApi, "entries">,
  context: Context,
): Promise<readonly EntryRecord[]> {
  const newestFirst: EntryRecord[] = [];
  let cursor: Cursor | undefined;
  do {
    const page = await read.entries({ order: "descending" }, PAGE, cursor, context);
    for (const entry of page.items) {
      newestFirst.push(entry);
      if (WakeContextEntry.is(entry)) return newestFirst.toReversed();
    }
    cursor = page.next;
  } while (cursor !== undefined);
  const lastAnswer = newestFirst.findIndex(answered);
  return newestFirst.slice(0, lastAnswer === -1 ? undefined : lastAnswer).toReversed();
}

/**
 * The notices no answered request has held, in full or in a summary, oldest first. Read from the
 * raw history, which a compaction or a new context hides but never removes.
 */
export async function readUnseenNotices(
  read: Pick<HookApi, "entries">,
  context: Context,
): Promise<readonly NoticeFacts[]> {
  const history = await historyToFold(read, context);
  return history.reduce(after, []).map(({ notice }) => notice);
}
