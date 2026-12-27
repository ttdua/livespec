import { withNewestMessages, withOlderMessages, type ThreadPage } from "../domain.ts";
import { getThread } from "../remote/timelines.remote.ts";
import type { LiveItem } from "#lib/features/dialogs/index.ts";
import { usePagedLog, type PagedLog } from "./use-paged-log.svelte.ts";

export type Thread = PagedLog<ThreadPage>;

/** The chat thread of a Shaping: `log.next` is set while `loadOlder` has more to load. */
export function useThread(shapingId: () => string, item: LiveItem): Thread {
  return usePagedLog<ThreadPage, ThreadPage>(
    {
      name: "thread",
      subject: shapingId,
      newest: (id) => getThread({ shapingId: id }),
      withNewest: withNewestMessages,
      older(id, { next: cursor }) {
        if (cursor === undefined) return undefined;
        return {
          query: getThread({ shapingId: id, cursor }),
          join: (log, page) => withOlderMessages(log, page, cursor),
        };
      },
    },
    item,
  );
}
