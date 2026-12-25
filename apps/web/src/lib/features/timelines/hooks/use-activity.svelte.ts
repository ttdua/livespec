import {
  withNewestActivity,
  withOlderActivity,
  type ActivityLog,
  type ActivityPage,
} from "../domain.ts";
import { getActivity } from "../remote/timelines.remote.ts";
import type { LiveItem } from "#lib/features/dialogs/index.ts";
import { usePagedLog, type PagedLog } from "./use-paged-log.svelte.ts";

export type Activity = PagedLog<ActivityLog>;

/** The activity of a session: `log.hasOlder` tells whether `loadOlder` has more to load. */
export function useActivity(sessionId: () => string, item: LiveItem): Activity {
  return usePagedLog<ActivityPage, ActivityLog>(
    {
      name: "activity",
      subject: sessionId,
      newest: (id) => getActivity({ sessionId: id }),
      withNewest: withNewestActivity,
      older(id, { rows, hasOlder }) {
        const before = rows[0]?.seq;
        if (!hasOlder || before === undefined) return undefined;
        return { query: getActivity({ sessionId: id, before }), join: withOlderActivity };
      },
    },
    item,
  );
}
