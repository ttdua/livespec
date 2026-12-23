import { mergeActivity, prependActivity } from "./activity-pages.ts";
import type { ActivityPage } from "./types.ts";

/** The loaded activity of a session, ascending and without gaps. */
export type ActivityLog = Pick<ActivityPage, "rows" | "hasOlder">;

/** `log` joined with the newest page; a page that does not overlap it replaces it. */
export function withNewestActivity(
  log: ActivityLog | undefined,
  { rows: newest, hasOlder }: ActivityPage,
): ActivityLog {
  if (log === undefined) return { rows: newest, hasOlder };
  const { rows } = mergeActivity(log.rows, newest);
  const startsWithPage = rows[0]?.seq === newest[0]?.seq;
  return { rows, hasOlder: startsWithPage ? hasOlder : log.hasOlder };
}

/** `log` with an older page before it; a page read for rows that are gone changes nothing. */
export function withOlderActivity(log: ActivityLog, older: ActivityPage): ActivityLog {
  const rows = prependActivity(log.rows, older.rows);
  return rows === log.rows ? log : { rows, hasOlder: older.hasOlder };
}
