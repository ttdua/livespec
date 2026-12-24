import type { ThreadPage } from "./types.ts";

const pageOf = (messages: ThreadPage["messages"], next: string | undefined): ThreadPage => ({
  messages,
  ...(next === undefined ? {} : { next }),
});

/**
 * The loaded messages joined with the newest page, oldest first; `next` is the cursor before the
 * first of them. A page that is the whole thread, or does not reach the loaded messages, replaces
 * them.
 */
export function withNewestMessages(log: ThreadPage | undefined, newest: ThreadPage): ThreadPage {
  const first = newest.messages[0];
  if (log === undefined || first === undefined || newest.next === undefined) return newest;
  const overlap = log.messages.findIndex((m) => m.id === first.id);
  if (overlap === -1) return newest;
  return pageOf([...log.messages.slice(0, overlap), ...newest.messages], log.next);
}

/** `log` with the page of `cursor` before it, unless the log no longer starts at that cursor. */
export function withOlderMessages(log: ThreadPage, older: ThreadPage, cursor: string): ThreadPage {
  if (log.next !== cursor) return log;
  return pageOf([...older.messages, ...log.messages], older.next);
}
