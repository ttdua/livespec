import type { ChatEntryView, ChatPageView } from "./views.ts";

/**
 * Every loaded entry once, newest first, in the order first page, `carry`, older pages. `carry` is
 * what earlier reads of the first page held, so a first page that moved on (new messages) leaves
 * no gap before the older pages. An entry present in a page shows that page's (fresh) copy.
 */
export function mergeEntries(
  first: ChatPageView | undefined,
  carry: readonly ChatEntryView[],
  older: readonly (ChatPageView | undefined)[],
): readonly ChatEntryView[] {
  const fresh = new Map<string, ChatEntryView>();
  for (const entry of [first?.entries ?? [], ...older.map((p) => p?.entries ?? [])].flat()) {
    if (!fresh.has(entry.message.id)) fresh.set(entry.message.id, entry);
  }
  const seen = new Set<string>();
  const merged: ChatEntryView[] = [];
  for (const entry of [
    ...(first?.entries ?? []),
    ...carry,
    ...older.flatMap((p) => p?.entries ?? []),
  ]) {
    if (seen.has(entry.message.id)) continue;
    seen.add(entry.message.id);
    merged.push(fresh.get(entry.message.id) ?? entry);
  }
  return merged;
}

/** The cursor of the next older page; `undefined` when the last loaded page has none or has not arrived. */
export function nextCursor(
  first: ChatPageView | undefined,
  older: readonly (ChatPageView | undefined)[],
): string | undefined {
  return (older.length === 0 ? first : older.at(-1))?.next;
}
