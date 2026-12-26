import { untrack } from "svelte";
import { isFollowing, NEWEST_PAGE } from "../domain/window.ts";
import { markOpened, setReopening, wasOpen } from "./chat-memory.svelte.ts";
import type { LoadedPages, PageQuery } from "./use-loaded-pages.svelte.ts";

const isUnread = (query: PageQuery): boolean => !query.ready || query.error !== undefined;

const readFresh = (query: PageQuery): Promise<unknown> =>
  query.ready || query.error !== undefined ? query.refresh() : Promise.resolve(query);

async function reopen(
  projectId: string,
  loaded: LoadedPages,
  isClosed: () => boolean,
): Promise<void> {
  setReopening(projectId, true);
  await Promise.allSettled(loaded.queries.map(readFresh));
  if (isClosed()) return;
  if (!isFollowing(loaded.window) && loaded.queries.some(isUnread)) {
    loaded.show([NEWEST_PAGE]);
    await Promise.allSettled(loaded.queries.map((query) => query.refresh()));
    if (isClosed()) return;
  }
  setReopening(projectId, false);
}

/**
 * Reads the remembered pages of a chat again when it was open before in this tab; `isReopening`
 * holds meanwhile, from before the first render. When one of them cannot be read, only the newest
 * page is loaded; a copy of it read earlier stays when it cannot be read either.
 */
export function useReopening(id: () => string, loaded: LoadedPages): void {
  $effect.pre(() => {
    const projectId = id();
    const closing = new AbortController();
    untrack(() => {
      if (wasOpen(projectId)) void reopen(projectId, loaded, () => closing.signal.aborted);
    });
    return () => {
      closing.abort();
      setReopening(projectId, false);
      markOpened(projectId);
    };
  });
}
